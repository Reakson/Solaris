import { useEffect, useState, type FormEvent } from "react";
import { api, message, type Profile } from "../api";
import { Brand } from "../components/Brand";
import { enrollDevice } from "../crypto/device-store";

interface Invitation {
  organization: string; email: string; status: "invited" | "pending" | "approved" | "denied";
}

export function InvitationPage({ token, profile, onLogin, onLogout, leave }: {
  token: string; profile: Profile | null; onLogin: (profile: Profile) => void; onLogout: () => void; leave: () => void;
}) {
  const [invite, setInvite] = useState<Invitation>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, refresh] = useState(0);
  const pending = invite?.status === "pending";
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const result = await api<Invitation>("/invitations/status", "POST", { token });
        if (active) { setInvite(result); setError(""); }
      } catch (e) { if (active) setError(message(e)); }
    }
    void load();
    const timer = pending ? window.setInterval(load, 5000) : undefined;
    return () => { active = false; clearInterval(timer); };
  }, [token, pending, revision]);

  async function request() {
    setBusy(true); setError("");
    try { setInvite(await api<Invitation>("/invitations/request", "POST", { token })); }
    catch (e) { setError(message(e)); } finally { setBusy(false); }
  }
  async function enroll(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!invite || invite.status !== "approved") return;
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true); setError("");
    try {
      const public_key = await enrollDevice();
      onLogin(await api<Profile>("/register", "POST", { ...fields, email: invite.email, public_key, invitation: token }));
      leave();
    } catch (e) { setError(message(e)); } finally { setBusy(false); }
  }
  return <div className="shell"><header className="topbar"><Brand /><span className="header-note">Organization invitation</span></header>
    <main className="join-card panel"><p className="kicker">Workspace access</p>
      <h1>{invite?.organization ?? "Your invitation"}</h1>
      {invite && <p className="intro">Invitation for <strong>{invite.email}</strong></p>}
      {profile ? <><p>You are signed in as {profile.email}. Sign out to use this invitation.</p>
        <button onClick={async () => {
          try { await api("/logout", "POST"); onLogout(); } catch (e) { setError(message(e)); }
        }}>Sign out</button></> : <>
        {invite?.status === "invited" && <><p>Ask the workspace administrator to approve your membership.</p>
          <button className="primary" disabled={busy} onClick={request}>Request access</button></>}
        {pending && <div className="notice" role="status"><strong>Waiting for approval</strong><p>This page updates automatically.
          You can also reopen the link in your invitation email.</p></div>}
        {invite?.status === "denied" && <p className="notice">Your request was denied. Contact your administrator if you need a new invitation.</p>}
        {invite?.status === "approved" && <form onSubmit={enroll}>
          <p className="notice">Request approved. Finish setting up your account on the browser you’ll use for your vault.</p>
          <label>Username<input name="username" autoComplete="nickname" maxLength={80} defaultValue={invite.email.split("@")[0]} required /></label>
          <label>Password<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={256} required /></label>
          <small>Use at least 12 characters. Your device key is stored only in this browser profile. Clearing site data removes it.</small>
          <button className="primary submit" disabled={busy}>{busy ? "Enrolling…" : "Enroll this device"}</button>
        </form>}
      </>}
      {!invite && !error && <p role="status">Checking your invitation…</p>}
      {error && <><p role="alert">{error}</p><button onClick={() => refresh(v => v + 1)}>Check status again</button></>}
      <div className="auth-options"><button disabled={busy} onClick={leave}>Back to Solaris</button></div>
    </main></div>;
}
