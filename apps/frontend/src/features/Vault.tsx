import { useEffect, useState } from "react";
import { CloudUpload, FileLock2, RefreshCw, UserPlus } from "lucide-react";
import { api, managesFiles, managesTeam, message, type Profile, type VaultFile } from "../api";
import { deviceKey } from "../crypto/device-store";
import { filename, unwrap } from "../crypto/envelope";
import { download, previewText, upload } from "./transfers";
import { Sharing } from "./Sharing";
import { Recovery } from "./Recovery";

function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

export function Vault({ profile, onRecovery }: { profile: Profile; onRecovery: (key: string, easy: boolean) => void }) {
  const [files, setFiles] = useState<(VaultFile & { label: string })[]>([]);
  const [device, setDevice] = useState<CryptoKey>();
  const [restored, setRestored] = useState(false);
  const [ready, setReady] = useState(false);
  const [offset, setOffset] = useState(0);
  const [revision, refresh] = useState(0);
  const [shared, setShared] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const canUpload = managesFiles(profile.role) && !!device && ready && !busy;
  const [preview, setPreview] = useState<{ id: string; text: string }>();
  useEffect(() => {
    let active = true;
    setReady(false); setFiles([]); setError(""); setPreview(undefined);
    async function load() {
      const [original, page] = await Promise.all([deviceKey(profile.public_key), api<VaultFile[]>(`/files?offset=${offset}`)]);
      const device = original ?? (profile.recovery_public_key ? await deviceKey(profile.recovery_public_key) : undefined);
      const rows = await Promise.all(page.map(async entry => {
        const file = original ? entry : { ...entry, wrapped_key: entry.recovery_wrapped_key ?? "" };
        let label = "Locked file";
        if (device) {
          try { label = await filename(file, await unwrap(file, device)); }
          catch { label = "Cannot authenticate encrypted filename"; }
        }
        return { ...file, label };
      }));
      if (active) { setDevice(device); setRestored(!original && !!device); setFiles(rows); setReady(true); }
    }
    load().catch(e => active && setError(message(e)));
    return () => { active = false; };
  }, [profile.public_key, profile.recovery_public_key, offset, revision]);

  async function transfer(label: string, action: () => Promise<void>) {
    setBusy(label); setError("");
    try { await action(); } catch (e) { setError(message(e)); } finally { setBusy(""); }
  }

  function addFile(file: File) {
    if (!canUpload) return;
    void transfer("Encrypting and uploading…", async () => {
      await upload(file, profile);
      setOffset(0);
      refresh(n => n + 1);
    });
  }

  function deleteFile(file: VaultFile & { label: string }) {
    if (!window.confirm(`Delete “${file.label}” from the vault for everyone? This cannot be undone. Copies already downloaded will remain.`)) return;
    void transfer("Deleting file…", async () => {
      await api(`/files/${file.id}`, "DELETE");
      if (files.length === 1 && offset > 0) setOffset(offset - 50);
      refresh(n => n + 1);
    });
  }

  return <section className="panel vault-library" data-dragging={dragging && canUpload}
    onDragOver={e => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = canUpload ? "copy" : "none";
      setDragging(canUpload);
    }}
    onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); }}
    onDrop={e => {
      e.preventDefault();
      setDragging(false);
      if (!canUpload) return;
      const files = e.dataTransfer.files;
      if (files.length !== 1) setError("Drop one file at a time.");
      else addFile(files[0]);
    }}>
    <div className="vault-head"><div><p className="kicker">Workspace / Files</p><h2>Encrypted vault</h2>
    <p className="intro">{ready && !device ? "Unlock your vault to access your files." :
      profile.role === "reader" ? "Open files shared with you on this device." : "Drop a file here or choose one to upload. Up to 25 MiB per file."}</p>
    </div><div className="actions">
    <button className="refresh" disabled={!!busy} onClick={() => device ? refresh(n => n + 1) : location.reload()}
      aria-label="Refresh" title="Refresh"><RefreshCw size={17} /></button>
    {managesFiles(profile.role) && device && <label className="upload">
      <CloudUpload size={20} /><strong>Upload a file</strong>
      <input aria-label="Upload file" type="file" disabled={!canUpload} onChange={e => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) addFile(file);
      }} /></label>}</div></div>
    {ready && <Recovery profile={profile} device={device} restored={restored} onChange={(key, easy) => {
      if (key === profile.recovery_public_key) refresh(n => n + 1);
      else onRecovery(key, easy);
    }} />}
    <p role="status">{busy || (!ready && !error ? "Opening vault…" : "")}</p>
    {error && <p role="alert">{error}</p>}
    {!!files.length && <div className="file-columns file-legend" aria-hidden="true"><span>Name</span><span>Access</span><span>Added</span><span>Actions</span></div>}
    {ready && device && !files.length && <div className="empty">
      <img src="/vault.svg" alt="" width="156" height="133" />
      <h3>{offset ? "End of the file list" : profile.role === "reader" ? "No shared files yet" : "Your vault is empty"}</h3>
      <p>{offset ? "Go back to see earlier results." : profile.role === "reader" ? "Files shared with you will appear here." : "Upload your first file. It stays private until you share it."}</p>
      {managesTeam(profile.role) && !offset && <a href="#invite-teammate"><UserPlus size={17} />Invite a teammate</a>}
    </div>}
    {files.map(file => <article key={file.id} className="file">
      <div className="file-columns"><div className="file-name"><FileLock2 size={24} /><div><strong>{file.label}</strong>
        <small>{fileSize(file.size - 16)}</small></div></div>
        <span className="access-status">{file.owner_id === profile.id ? "Owned by you" : "Shared with you"}</span>
        <time dateTime={new Date(file.created * 1000).toISOString()}>{new Date(file.created * 1000).toLocaleDateString()}</time>
        <div className="actions">
        {file.size <= 1024 * 1024 + 16 && /\.(txt|csv|md|json|log)$/i.test(file.label) &&
          <button disabled={!device || !!busy} onClick={() => device && transfer("Opening text preview…", async () => {
            setPreview({ id: file.id, text: await previewText(file, device) });
          })}>Preview</button>}
        <button disabled={!device || !!busy} onClick={() => device && transfer("Downloading and decrypting…", () => download(file, device))}>Download</button>
        {file.owner_id === profile.id && managesFiles(profile.role) && <>
          <button disabled={!device || !!busy} onClick={() => setShared(shared === file.id ? "" : file.id)}>Access</button>
          <button className="delete-action" disabled={!device || !!busy} onClick={() => deleteFile(file)}>Delete</button>
        </>}
      </div></div>
      {preview?.id === file.id && <section className="inset"><div className="row"><h3>Text preview</h3>
        <button onClick={() => setPreview(undefined)}>Close preview</button></div><pre>{preview.text}</pre></section>}
      {shared === file.id && device && managesFiles(profile.role) && <Sharing file={file} device={device} />}
    </article>)}
    {(offset > 0 || files.length === 50) && <div className="actions paging">
      <button disabled={!ready || !offset || !!busy} onClick={() => setOffset(offset - 50)}>Previous</button>
      <button disabled={!ready || files.length < 50 || !!busy} onClick={() => setOffset(offset + 50)}>Next</button></div>}
  </section>;
}
