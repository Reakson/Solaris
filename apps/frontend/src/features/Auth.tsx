import { useState, type FormEvent } from "react";
import { message, type Profile } from "../api";
import { registerAccount, signIn } from "../crypto/recovery";
import { Brand, VaultDial } from "../components/Brand";

export function Auth({ mode, onLogin }: { mode: "login" | "create" | "join"; onLogin: (p: Profile) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [easy, setEasy] = useState(true);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    if (mode === "join") {
      const value = String(data.invitation).trim();
      const token = value.includes("#") ? new URLSearchParams(value.split("#")[1]).get("invite") : value;
      if (!token) { setError("Enter your Solaris invitation link."); return; }
      window.location.hash = new URLSearchParams({invite: token}).toString();
      return;
    }
    setBusy(true); setError("");
    try {
      onLogin(mode === "login" ? await signIn(String(data.email), String(data.password)) : await registerAccount(data, easy));
    } catch (e) { setError(message(e)); } finally { setBusy(false); }
  }
  const title = mode === "login" ? "Welcome back." : mode === "create" ? "Create your workspace." : "Join your team.";
  return <div className="shell">
    <header className="topbar"><a href="#" aria-label="Solaris home"><Brand /></a><a className="header-note" href="#">Back to overview</a></header>
    <main className="auth-layout">
    <aside className="cover">
      <div className="cover-intro"><p className="kicker">The organization vault</p>
        <h2>Keep it private.<br /><em>Share with intent.</em></h2>
        <p>Encrypt files on your device. Choose which teammates can open them.</p></div>
      <VaultDial />
      <div className="cover-caption"><span>Device encryption</span><span>AES-256-GCM</span></div>
    </aside>
    <section className="auth-form">
    <p className="kicker">Workspace access</p><h1>{title}</h1>
    <p className="intro">{mode === "login" ? "Sign in to your organization’s vault." :
      mode === "create" ? "Set up your organization and its first device." : "Open the link in your invitation email, or paste it below."}</p>
    <form onSubmit={submit} key={mode}>
      {mode === "create" && <div className="new-account">
        <label>Organization name<input name="organization" autoComplete="organization" maxLength={100} required /></label>
        <label>Username<input name="username" autoComplete="nickname" maxLength={80} required /></label>
      </div>}
      {mode === "join" ? <label>Invitation link or code<input name="invitation" required /></label> : <>
      <label>Email<input name="email" type="email" placeholder="you@company.com" autoComplete="username" required /></label>
      <label>Password<input name="password" type="password" placeholder={mode === "create" ? "At least 12 characters" : undefined} minLength={mode === "login" ? 1 : 12}
        maxLength={256} autoComplete={mode === "login" ? "current-password" : "new-password"} required /></label></>}
      {mode === "create" && <UnlockChoice easy={easy} setEasy={setEasy} />}
      <button className="primary submit" disabled={busy}>{busy ? "Working…" : mode === "login" ? "Sign in" : mode === "join" ? "Open invitation" : "Create workspace"}<span aria-hidden="true">→</span></button>
    </form>
    {error && <p role="alert">{error}</p>}
    <div className="auth-options" aria-label="Other account actions" role="group">
      {mode === "login" ? <>
        <span>New to Solaris?</span>
        <button disabled={busy} onClick={() => { location.hash = "create"; }}>Create organization</button>
        <button disabled={busy} onClick={() => { location.hash = "join"; }}>Accept invitation</button>
      </> : <button disabled={busy} onClick={() => { location.hash = "signin"; }}>Back to sign in</button>}
    </div>
    </section></main>
    <footer className="shell-footer"><span>Solaris · Organization vault</span><span>Local pilot</span></footer>
  </div>;
}

export function UnlockChoice({easy, setEasy}: {easy: boolean; setEasy: (easy: boolean) => void}) {
  return <div className="unlock-choice">
    <label className="saved-code"><input type="checkbox" checked={easy} onChange={e => setEasy(e.target.checked)} />
      Unlock my files when I sign in on other devices</label>
    <small>{easy ? "Anyone with your password can open your files. Use a strong, unique password."
      : "Only this browser can open files until you set up recovery."}</small>
  </div>;
}
