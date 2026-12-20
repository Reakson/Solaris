import { api, type Profile } from "../api";
import { deviceKey, enrollDevice, saveDeviceKey } from "./device-store";
import { decode, encode, rsa, rsaKeygen, unwrap, wrap } from "./envelope";

const subtle = crypto.subtle;
const utf8 = new TextEncoder();
const version = "solaris:recovery:v1";
interface Backup { public_key: string; backup: string }
interface Setup { challenge: string; grants: Record<string, string> }
type Binding = Pick<Profile, "id" | "public_key" | "password_unlock"> | { public_key: string; password_unlock: true };

// Use independent, domain-separated login and wrapping keys. Only the login
// credential is sent to the API for accounts using password unlock.
async function passwordKeys(password: string, salt: string) {
  const input = await subtle.importKey("raw", utf8.encode(password), "PBKDF2", false, ["deriveBits"]);
  const master = await subtle.deriveBits({
    name: "PBKDF2", salt: decode(salt), iterations: 600_000, hash: "SHA-256",
  }, input, 256);
  const root = await subtle.importKey("raw", master, "HKDF", false, ["deriveBits", "deriveKey"]);
  const purpose = (name: string) => ({
    name: "HKDF", hash: "SHA-256", salt: decode(salt), info: utf8.encode(`solaris:password:v1:${name}`),
  });
  const login = encode(await subtle.deriveBits(purpose("login"), root, 256));
  const key = await subtle.deriveKey(purpose("backup"), root, { name: "AES-GCM", length: 256 },
    false, ["wrapKey", "unwrapKey"]);
  return { login, key };
}

export async function registerAccount(fields: Record<string, FormDataEntryValue>, easy: boolean) {
  const public_key = await enrollDevice();
  if (!easy) return api<Profile>("/register", "POST", { ...fields, public_key });
  const salt = encode(crypto.getRandomValues(new Uint8Array(16)));
  const { login, key } = await passwordKeys(String(fields.password), salt);
  // Registration hasn't assigned a member ID yet. Bind to the unique primary key instead.
  const backup = await createBackup({ public_key, password_unlock: true }, key);
  return api<Profile>("/register", "POST", {
    ...fields, password: login, public_key, unlock: { ...backup, salt },
  });
}

async function loginKeys(email: string, password: string) {
  const { salt } = await api<{ salt: string | null }>("/login/options", "POST", { email });
  return salt ? passwordKeys(password, salt) : null;
}

export async function ownerCredential(profile: Profile, password: string) {
  if (!profile.password_unlock) return password;
  const keys = await loginKeys(profile.email, password);
  if (!keys) throw new Error("Sign in again to verify ownership.");
  return keys.login;
}

export async function signIn(email: string, password: string) {
  const keys = await loginKeys(email, password);
  const profile = await api<Profile>("/login", "POST", { email, password: keys ? keys.login : password });
  if (profile.role !== "auditor" && keys && profile.password_unlock && profile.recovery_public_key &&
      !await deviceKey(profile.public_key) && !await deviceKey(profile.recovery_public_key)) {
    await restoreKey(profile, keys.key);
  }
  return profile;
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

export function newRecoveryCode() {
  return hex(crypto.getRandomValues(new Uint8Array(32))).toUpperCase().match(/.{8}/g)!.join("-");
}

async function codeKey(code: string) {
  const value = code.replace(/[\s-]/g, "");
  if (!/^[0-9a-f]{64}$/i.test(value)) throw new Error("Enter all eight groups of your recovery code.");
  const bytes = Uint8Array.from(value.match(/../g)!, pair => parseInt(pair, 16));
  return subtle.importKey("raw", bytes, "AES-GCM", false, ["wrapKey", "unwrapKey"]);
}

function parameters(profile: Binding, publicKey: string, iv: Uint8Array<ArrayBuffer>) {
  const context = profile.password_unlock
    ? ["solaris:password:v1", profile.public_key, publicKey]
    : [version, profile.id, profile.public_key, publicKey];
  return { name: "AES-GCM", iv, additionalData: utf8.encode(JSON.stringify(context)) };
}

async function openBackup(profile: Binding, data: Backup, key: CryptoKey) {
  const bytes = decode(data.backup);
  const privateKey = await subtle.unwrapKey("pkcs8", bytes.subarray(12), key,
    parameters(profile, data.public_key, bytes.subarray(0, 12)), rsa, false, ["unwrapKey"]);
  // Verify this private key belongs to the advertised public key even in an empty vault.
  const probe = await subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["decrypt"]);
  await unwrap({ envelope_version: 1, wrapped_key: await wrap(probe, data.public_key) }, privateKey);
  return privateKey;
}

async function restoreKey(profile: Profile, key: CryptoKey) {
  const data = await api<Backup>("/recovery");
  if (data.public_key !== profile.recovery_public_key) throw new Error("Recovery settings changed. Reload and try again.");
  const privateKey = await openBackup(profile, data, key).catch(() => {
    if (profile.password_unlock) throw new Error("Could not unlock your files. Check your password and try again.");
    throw new Error("This code could not unlock the backup. Check your account and use your latest code.");
  });
  await saveDeviceKey(data.public_key, privateKey);
}

export async function restoreRecovery(profile: Profile, value: string) {
  if (!profile.password_unlock) return restoreKey(profile, await codeKey(value));
  const { salt } = await api<{ salt: string }>("/login/options", "POST", { email: profile.email });
  await restoreKey(profile, (await passwordKeys(value, salt)).key);
}

async function createBackup(profile: Binding, key: CryptoKey) {
  // Only this separate, short-lived recovery pair is generated exportable for wrapping.
  const pair = await subtle.generateKey(rsaKeygen, true, ["wrapKey", "unwrapKey"]);
  const publicKey = encode(await subtle.exportKey("spki", pair.publicKey));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await subtle.wrapKey("pkcs8", pair.privateKey, key, parameters(profile, publicKey, iv));
  const data = { public_key: publicKey, backup: encode(new Uint8Array([...iv, ...new Uint8Array(ciphertext)])) };
  await openBackup(profile, data, key);
  return data;
}

export async function enableRecovery(profile: Profile, device: CryptoKey, value: string, easy: boolean) {
  const salt = encode(crypto.getRandomValues(new Uint8Array(16)));
  const keys = easy ? await passwordKeys(value, salt) : null;
  const data = await createBackup({ ...profile, password_unlock: easy }, keys ? keys.key : await codeKey(value));
  const publicKey = data.public_key;
  const setup = await api<Setup>("/recovery/prepare", "POST", data);
  const challenge = await subtle.unwrapKey("raw", decode(setup.challenge), device,
    { name: rsa.name, label: utf8.encode(version) }, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const proof = hex(new Uint8Array(await subtle.sign("HMAC", challenge, utf8.encode(publicKey))));
  const grants: Record<string, string> = {};
  for (const [id, wrapped_key] of Object.entries(setup.grants)) {
    const fileKey = await unwrap({ envelope_version: 1, wrapped_key }, device, true);
    grants[id] = await wrap(fileKey, publicKey);
  }
  const upgrade = keys ? { salt, current_password: value, login_secret: keys.login } : undefined;
  await api("/recovery", "PUT", { ...data, grants, proof, upgrade });
  return publicKey;
}
