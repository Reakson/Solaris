const subtle = crypto.subtle;
export const rsa = { name: "RSA-OAEP", hash: "SHA-256" };
export const rsaKeygen = { ...rsa, modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) };
const encoder = new TextEncoder();
export const MAX_BYTES = 25 * 1024 * 1024;

export interface Envelope {
  envelope_version: number;
  content_iv: string;
  name_iv: string;
  encrypted_name: string;
  wrapped_key: string;
}

// Only short envelope fields use base64. File bytes remain binary.
export function encode(value: ArrayBuffer | Uint8Array) {
  return btoa(String.fromCharCode(...new Uint8Array(value as ArrayBuffer)));
}

export function decode(value: string) {
  return Uint8Array.from(atob(value), c => c.charCodeAt(0));
}

export async function newDevice() {
  const pair = await subtle.generateKey(rsaKeygen, false, ["wrapKey", "unwrapKey"]);
  return {
    publicKey: encode(await subtle.exportKey("spki", pair.publicKey)),
    privateKey: pair.privateKey,
  };
}

export async function wrap(key: CryptoKey, publicKey: string) {
  const recipient = await subtle.importKey("spki", decode(publicKey), rsa, false, ["wrapKey"]);
  return encode(await subtle.wrapKey("raw", key, recipient, { name: rsa.name }));
}

export async function wrapForMember(key: CryptoKey, publicKey: string, recoveryKey?: string | null) {
  return {
    wrapped_key: await wrap(key, publicKey),
    ...(recoveryKey && { recovery_public_key: recoveryKey, recovery_wrapped_key: await wrap(key, recoveryKey) }),
  };
}

export async function unwrap(file: Pick<Envelope, "envelope_version" | "wrapped_key">, device: CryptoKey, forSharing = false) {
  if (file.envelope_version !== 1) throw new Error("Unsupported encryption format.");
  return subtle.unwrapKey("raw", decode(file.wrapped_key), device, { name: rsa.name },
    { name: "AES-GCM", length: 256 }, forSharing, ["decrypt"]);
}

function aes(iv: Uint8Array<ArrayBuffer>, part: "name" | "content") {
  return { name: "AES-GCM", iv, additionalData: encoder.encode(`solaris:v1:${part}`), tagLength: 128 };
}

export async function seal(file: File, publicKey: string, recoveryKey?: string | null) {
  if (file.size > MAX_BYTES) throw new Error("The pilot supports files up to 25 MiB.");
  const name = encoder.encode(file.name);
  if (!name.length || name.length > 1024) throw new Error("Filename must be 1–1024 UTF-8 bytes.");
  const key = await subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const contentIV = crypto.getRandomValues(new Uint8Array(12));
  const nameIV = contentIV.slice();
  nameIV[0] ^= 1; // Distinct nonces under this single-use file key.
  const content = await subtle.encrypt(aes(contentIV, "content"), key, await file.arrayBuffer());
  return {
    content,
    envelope: {
      envelope_version: 1, size: content.byteLength, content_iv: encode(contentIV), name_iv: encode(nameIV),
      encrypted_name: encode(await subtle.encrypt(aes(nameIV, "name"), key, name)),
      ...await wrapForMember(key, publicKey, recoveryKey),
    },
  };
}

export async function filename(file: Envelope, key: CryptoKey) {
  const bytes = await subtle.decrypt(aes(decode(file.name_iv), "name"), key, decode(file.encrypted_name));
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

export function openContent(file: Envelope, key: CryptoKey, ciphertext: ArrayBuffer) {
  return subtle.decrypt(aes(decode(file.content_iv), "content"), key, ciphertext);
}
