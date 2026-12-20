import { api, type Profile, type VaultFile } from "../api";
import { filename, openContent, seal, unwrap } from "../crypto/envelope";

export async function upload(file: File, profile: Profile) {
  const { content, envelope } = await seal(file, profile.public_key, profile.recovery_public_key);
  const { id, upload } = await api<{ id: string; upload: { url: string; fields: Record<string, string> } }>(
    "/files", "POST", envelope);
  const form = new FormData();
  for (const [field, value] of Object.entries(upload.fields)) form.append(field, value);
  form.append("file", new Blob([content]), "ciphertext");
  const result = await fetch(upload.url, { method: "POST", body: form, credentials: "omit" });
  if (!result.ok) throw new Error("Object storage did not accept the upload.");
  await api(`/files/${id}/complete`, "POST");
}

async function fetchContent(file: VaultFile, device: CryptoKey, purpose: "preview" | "download") {
  const key = await unwrap(file, device);
  const { url } = await api<{ url: string }>(`/files/${file.id}/download?purpose=${purpose}`, "POST");
  const response = await fetch(url, { credentials: "omit" });
  if (!response.ok) throw new Error("Download failed. Request a new download.");
  const bytes = await openContent(file, key, await response.arrayBuffer());
  return { bytes, name: await filename(file, key) };
}

export async function previewText(file: VaultFile, device: CryptoKey) {
  const { bytes } = await fetchContent(file, device, "preview");
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

export async function download(file: VaultFile, device: CryptoKey) {
  const { bytes, name } = await fetchContent(file, device, "download");
  const a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(new Blob([bytes]));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}
