import { useEffect, useState } from "react";
import { api, message, type Profile, type VaultFile } from "../api";
import { deviceKey } from "../crypto/device-store";
import { filename, unwrap } from "../crypto/envelope";
import { download, previewText, upload } from "./transfers";
import { Sharing } from "./Sharing";

export function Vault({ profile }: { profile: Profile }) {
  const [files, setFiles] = useState<(VaultFile & { label: string })[]>([]);
  const [device, setDevice] = useState<CryptoKey>();
  const [ready, setReady] = useState(false);
  const [offset, setOffset] = useState(0);
  const [revision, refresh] = useState(0);
  const [shared, setShared] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{ id: string; text: string }>();
  useEffect(() => {
    let active = true;
    setReady(false); setFiles([]); setError(""); setPreview(undefined);
    async function load() {
      const [device, page] = await Promise.all([deviceKey(profile.public_key), api<VaultFile[]>(`/files?offset=${offset}`)]);
      const rows = await Promise.all(page.map(async file => {
        let label = "Locked file";
        if (device) {
          try { label = await filename(file, await unwrap(file, device)); }
          catch { label = "Cannot authenticate encrypted filename"; }
        }
        return { ...file, label };
      }));
      if (active) { setDevice(device); setFiles(rows); setReady(true); }
    }
    load().catch(e => active && setError(message(e)));
    return () => { active = false; };
  }, [profile.public_key, offset, revision]);

  async function transfer(label: string, action: () => Promise<void>) {
    setBusy(label); setError("");
    try { await action(); } catch (e) { setError(message(e)); } finally { setBusy(""); }
  }

  function deleteFile(file: VaultFile & { label: string }) {
    if (!window.confirm(`Delete “${file.label}” from the vault for everyone? This cannot be undone. Copies already downloaded will remain.`)) return;
    void transfer("Deleting file…", async () => {
      await api(`/files/${file.id}`, "DELETE");
      if (files.length === 1 && offset > 0) setOffset(offset - 50);
      refresh(n => n + 1);
    });
  }

  return <section className="panel vault-library">
    <div className="vault-head"><div><p className="kicker">Workspace / Files</p><h2>Encrypted vault</h2>
    <p className="intro">Your files and those shared with you. Filenames unlock on your enrolled device.</p>
    </div>
    {profile.role !== "reader" && <label className="upload">
      <span className="upload-icon" aria-hidden="true">↑</span>
      <span><strong>Upload a file</strong><small>Up to 25 MiB</small></span>
      <input aria-label="Upload file" type="file" disabled={!device || !ready || !!busy} onChange={e => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) void transfer("Encrypting and uploading…", async () => {
          await upload(file, profile.public_key); setOffset(0); refresh(n => n + 1);
        });
      }} /></label>}</div>
    {ready && !device && <p role="alert">Device key unavailable. Open Solaris in your enrolled browser profile.</p>}
    <p role="status">{busy || (!ready && !error ? "Opening vault…" : "")}</p>
    {error && <p role="alert">{error}</p>}
    <div className="file-columns file-legend" aria-hidden="true"><span>Name</span><span>Access</span><span>Added</span><span>Actions</span></div>
    {ready && !files.length && <div className="empty"><span aria-hidden="true" className="folder-icon" /><p>No files on this page.</p>
      <small>{offset ? "Go back to see earlier results." : profile.role === "reader" ? "Files shared with you will appear here." : "Upload your first file to start sharing."}</small></div>}
    {files.map(file => <article key={file.id} className="file">
      <div className="file-columns"><div className="file-name"><span className="doc-glyph" aria-hidden="true" /><div><strong>{file.label}</strong>
        <small>{((file.size - 16) / 1024).toFixed(1)} KiB</small></div></div>
        <span className="access-status">{file.owner_id === profile.id ? "Owned by you" : "Shared with you"}</span>
        <time dateTime={new Date(file.created * 1000).toISOString()}>{new Date(file.created * 1000).toLocaleDateString()}</time>
        <div className="actions">
        {file.size <= 1024 * 1024 + 16 && /\.(txt|csv|md|json|log)$/i.test(file.label) &&
          <button disabled={!device || !!busy} onClick={() => device && transfer("Opening text preview…", async () => {
            setPreview({ id: file.id, text: await previewText(file, device) });
          })}>Preview</button>}
        <button disabled={!device || !!busy} onClick={() => device && transfer("Downloading and decrypting…", () => download(file, device))}>Download</button>
        {file.owner_id === profile.id && profile.role !== "reader" && <>
          <button disabled={!device || !!busy} onClick={() => setShared(shared === file.id ? "" : file.id)}>Access</button>
          <button className="delete-action" disabled={!device || !!busy} onClick={() => deleteFile(file)}>Delete</button>
        </>}
      </div></div>
      {preview?.id === file.id && <section className="inset"><div className="row"><h3>Text preview</h3>
        <button onClick={() => setPreview(undefined)}>Close preview</button></div><pre>{preview.text}</pre></section>}
      {shared === file.id && device && profile.role !== "reader" && <Sharing file={file} device={device} />}
    </article>)}
    <div className="actions paging"><button disabled={!ready || !offset} onClick={() => setOffset(offset - 50)}>Previous</button>
      <button disabled={!ready || files.length < 50} onClick={() => setOffset(offset + 50)}>Next</button>
      <button disabled={!!busy} onClick={() => refresh(n => n + 1)}>Refresh</button></div>
  </section>;
}
