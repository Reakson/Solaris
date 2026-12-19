import { useEffect, useState, type FormEvent } from "react";
import { api, message, type Member } from "../api";

interface Event { id: string; created: number; actor: string; action: string; subject: string }
interface Monitor {
  local_inbox: boolean;
  members: { id: string; username: string; email: string; role: Member["role"]; online: boolean }[];
  requests: { id: string; email: string }[];
}
const labels: Record<string, string> = {
  "preview.authorized": "Requested a file preview", "download.authorized": "Requested a download",
  "file.uploaded": "Uploaded a file", "file.deleted": "Deleted a file", "request.approved": "Approved a join request",
  "request.denied": "Denied a join request", "invitation.sent": "Sent an invitation",
  "member.enrolled": "Enrolled a device", "access.granted": "Granted file access", "access.revoked": "Revoked file access",
  "member.role.reader": "Assigned Reader access", "member.role.editor": "Assigned Editor access",
  "member.role.admin": "Assigned Admin access",
};

export function Organization({currentId}: {currentId: string}) {
  const [monitor, setMonitor] = useState<Monitor>();
  const [events, setEvents] = useState<Event[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [revision, refresh] = useState(0);
  const [editing, setEditing] = useState<{id: string; previous: Member["role"]; next: Member["role"]}>();
  const [roleMessage, setRoleMessage] = useState("");
  const [roleError, setRoleError] = useState("");
  useEffect(() => {
    let active = true;
    let timer: number;
    async function load() {
      try {
        const [roster, events] = await Promise.all([api<Monitor>("/organization/monitor"), api<Event[]>("/audit")]);
        if (active) { setMonitor(roster); setEvents(events); setLoadError(""); }
      } catch (e) { if (active) setLoadError(message(e)); }
      if (active) timer = window.setTimeout(load, 10000);
    }
    void load();
    return () => { active = false; clearTimeout(timer); };
  }, [revision]);
  async function invite(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    setBusy(true); setError(""); setNotice("");
    try {
      await api("/invitations", "POST", data);
      setNotice(`Invitation sent to ${data.email}. The link is valid for 24 hours.`);
      form.reset(); refresh(n => n + 1);
    } catch (err) { setError(message(err)); } finally { setBusy(false); }
  }
  async function decide(id: string, status: "approved" | "denied") {
    setBusy(true); setError(""); setNotice("");
    try {
      await api(`/invitations/${id}/decision`, "POST", { status });
      setNotice(`Join request ${status}.`);
    } catch (e) { setError(message(e)); } finally { setBusy(false); refresh(n => n + 1); }
  }
  async function saveRole() {
    if (!editing) return;
    setBusy(true); setRoleError(""); setRoleMessage("");
    try {
      await api(`/members/${editing.id}/role`, "PATCH", {role: editing.next, previous_role: editing.previous});
      setRoleMessage("Member role updated.");
      setEditing(undefined);
    } catch (e) { setRoleError(message(e)); setEditing(undefined); }
    finally { setBusy(false); refresh(n => n + 1); }
  }
  return <section aria-label="Team dashboard" className="team-board">
    <div className="team-overview"><div className="row"><div><p className="kicker">Administration</p><h2>Team overview</h2></div>
      <button onClick={() => refresh(n => n + 1)}>Refresh monitor</button></div>
      <dl className="metrics">
        <div><dt>Team members</dt><dd>{monitor?.members.length ?? "—"}</dd></div>
        <div><dt><span className="signal" />Online now</dt><dd>{monitor?.members.filter(m => m.online).length ?? "—"}</dd></div>
        <div><dt>Pending requests</dt><dd>{monitor?.requests.length ?? "—"}</dd></div>
      </dl>{loadError && <p role="alert">{loadError}</p>}
    </div>
    <section className="panel directory"><p className="kicker">People &amp; permissions</p><h2>Member directory</h2>
      <p className="intro">New members join as Readers. Edit a member’s role to change their workspace permissions.</p>
      <ul className="roster">{monitor?.members.map(m => <li key={m.id}>
        <div className="member-line"><span className="avatar" aria-hidden="true">{m.username.slice(0, 2).toUpperCase()}</span>
          <div className="member-name"><strong>{m.username}</strong>{m.id === currentId && <em> You</em>}<small>{m.email}</small></div>
          <div className="member-tags"><span className={`role-chip ${m.role}`}>{m.role}</span>
          <span className={`presence ${m.online ? "online" : ""}`}>{m.online ? "Online" : "Offline"}</span></div>
          {m.id !== currentId && <button disabled={busy} aria-label={`Edit role for ${m.email}`} onClick={() => {
            setEditing({id: m.id, previous: m.role, next: m.role}); setRoleError(""); setRoleMessage("");
          }}>Edit role</button>}
        </div>
        {editing?.id === m.id && <div className="role-editor"><label>Workspace role
          <select value={editing.next} disabled={busy} onChange={e => setEditing({...editing, next: e.target.value as Member["role"]})}>
            <option value="reader">Reader — open shared files</option><option value="editor">Editor — upload and share own files</option>
            <option value="admin">Admin — manage members and roles</option>
          </select></label>
          {editing.next === "admin" && <small>Admins can invite people, change roles, and view activity. File grants still apply.</small>}
          <div className="actions"><button className="primary" disabled={busy || editing.next === editing.previous} onClick={saveRole}>Save role</button>
          <button disabled={busy} onClick={() => setEditing(undefined)}>Cancel</button></div></div>}
      </li>)}</ul>
      {!monitor && <p role="status">Loading members…</p>}
      {roleMessage && <p className="notice" role="status">{roleMessage}</p>}
      {roleError && <p role="alert">{roleError}</p>}
      <small className="section-footnote">Online within the last 90 seconds · Updates every 10 seconds</small>
    </section>
    <aside id="invite-teammate" className="panel access-desk"><p className="kicker">Onboarding</p><h2>Invite a teammate</h2>
    <p className="intro">Email a personal link. Review their request before they join.</p>
    <form onSubmit={invite}>
      <label>Teammate email<input name="email" type="email" placeholder="name@company.com" required /></label>
      <button className="primary" disabled={busy}>Send invitation</button>
    </form>
    {monitor?.local_inbox && <p className="mail-note">Development mail stays on this computer. <a href="http://localhost:8025" target="_blank" rel="noreferrer">Open test inbox ↗</a></p>}
    {notice && <p role="status" className="notice">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    <hr /><h3>Join requests</h3>
    {monitor && !monitor.requests.length && <p className="intro">No pending requests.</p>}
    {monitor?.requests.map(r => <div key={r.id} className="inset"><strong>{r.email}</strong>
      <div className="actions"><button disabled={busy} onClick={() => decide(r.id, "approved")}>Approve</button>
        <button disabled={busy} onClick={() => decide(r.id, "denied")}>Deny</button></div></div>)}
  </aside>
  <section className="panel team-monitor"><p className="kicker">Audit trail</p><h2>Recent vault activity</h2><small>Preview and download entries record authorized requests, not proof a person read or saved a file.</small>
    <ol className="activity">{events.map(e => <li key={e.id}><strong>{labels[e.action] ?? e.action}</strong>
      <small>{e.actor} · {new Date(e.created * 1000).toLocaleString()}</small><small>{e.subject}</small></li>)}</ol>
  </section></section>;
}
