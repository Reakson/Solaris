import { useEffect, useState, type FormEvent } from "react";
import { api, message, type Member, type Profile } from "../api";
import { ownerCredential } from "../crypto/recovery";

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
  "member.role.auditor": "Assigned Auditor access",
  "organization.transferred": "Transferred ownership",
  "recovery.enabled": "Updated vault recovery",
};

interface TeamProps { profile: Profile; onTransfer: () => void; onDelete: () => void }

export function Organization({profile, onTransfer, onDelete}: TeamProps) {
  const currentId = profile.id;
  const owner = profile.role === "owner";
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
  const loaded = !!monitor;
  useEffect(() => {
    // The roster and ownership controls change the page height after the first fetch.
    if (loaded && location.hash === "#invite-teammate") {
      document.getElementById("invite-teammate")?.scrollIntoView({ block: "center" });
    }
  }, [loaded]);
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
      <p className="intro">New members join as Readers. {owner
        ? "To make an Admin the new Owner, use Organization ownership below."
        : "Only the Owner can appoint or demote Admins."}</p>
      <ul className="roster">{monitor?.members.map(m => <li key={m.id}>
        <div className="member-line"><span className="avatar" aria-hidden="true">{m.username.slice(0, 2).toUpperCase()}</span>
          <div className="member-name"><strong>{m.username}</strong>{m.id === currentId && <em> You</em>}<small>{m.email}</small></div>
          <div className="member-tags"><span className={`role-chip ${m.role}`}>{m.role}</span>
          <span className={`presence ${m.online ? "online" : ""}`}>{m.online ? "Online" : "Offline"}</span></div>
          {m.id !== currentId && m.role !== "owner" && (owner || m.role !== "admin") &&
          <button disabled={busy} aria-label={`Edit role for ${m.email}`} onClick={() => {
            setEditing({id: m.id, previous: m.role, next: m.role}); setRoleError(""); setRoleMessage("");
          }}>Edit role</button>}
        </div>
          {editing?.id === m.id && m.role !== "owner" && (owner || m.role !== "admin") && <div className="role-editor"><label>Workspace role
          <select value={editing.next} disabled={busy} onChange={e => setEditing({...editing, next: e.target.value as Member["role"]})}>
            <option value="reader">Reader — open shared files</option><option value="editor">Editor — upload and share own files</option>
            <option value="auditor">Auditor — view activity and security reports</option>
            {owner && <option value="admin">Admin — manage members and roles</option>}
          </select></label>
          {editing.next === "admin" && <small>Admins can invite people, change roles, and view activity. File grants still apply.</small>}
          {editing.next === "auditor" && <small>Auditors cannot open files, including their own. Existing access resumes if they return to a file-enabled role.</small>}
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
    <Activity events={events} />
    {owner && monitor && <OwnerSettings profile={profile} members={monitor.members}
      onTransfer={() => { setEditing(undefined); setRoleMessage("Ownership transferred. You are now an Admin."); refresh(n => n + 1); onTransfer(); }}
      onDelete={onDelete} />}
  </section>;
}

function Activity({events}: {events: Event[]}) {
  return <section className="panel team-monitor"><p className="kicker">Audit trail</p><h2>Recent vault activity</h2><small>Preview and download entries record authorized requests, not proof a person read or saved a file.</small>
    {!events.length && <p className="intro">No activity yet.</p>}
    <ol className="activity">{events.map(e => <li key={e.id}><strong>{labels[e.action] ?? e.action}</strong>
      <small>{e.actor} · {new Date(e.created * 1000).toLocaleString()}</small><small>{e.subject}</small></li>)}</ol>
  </section>;
}

const metrics = {
  granted: "Access grants", revoked: "Revocations", role_changes: "Role changes",
  downloads: "Downloads authorized", previews: "Previews authorized", recovery_changes: "Recovery changes",
};
type Report = Record<keyof typeof metrics, number>;

export function SecurityReport() {
  const [report, setReport] = useState<Report>();
  const [events, setEvents] = useState<Event[]>([]);
  const [error, setError] = useState("");
  const [revision, refresh] = useState(0);
  useEffect(() => {
    let active = true;
    Promise.all([api<Report>("/organization/security"), api<Event[]>("/audit")]).then(([summary, activity]) => {
      if (active) { setReport(summary); setEvents(activity); setError(""); }
    }).catch(e => { if (active) setError(message(e)); });
    return () => { active = false; };
  }, [revision]);
  return <section className="team-board" aria-label="Security report">
    <div className="team-overview">
      <div className="row"><div><p className="kicker">Last 30 days</p><h2>Security report</h2></div>
        <button onClick={() => refresh(n => n + 1)}>Refresh report</button></div>
      {error && <p role="alert">{error}</p>}
      <dl className="metrics">{(Object.keys(metrics) as (keyof Report)[]).map(key =>
        <div key={key}><dt>{metrics[key]}</dt><dd>{report?.[key] ?? "—"}</dd></div>)}</dl>
    </div>
    {report && <Activity events={events} />}
  </section>;
}

function OwnerSettings({profile, members, onTransfer, onDelete}: TeamProps & { members: Monitor["members"] }) {
  const admins = members.filter(m => m.role === "admin" && m.id !== profile.id);
  const [action, setAction] = useState<"transfer" | "delete">();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true); setError("");
    try {
      const password = await ownerCredential(profile, String(form.get("password")));
      if (action === "transfer") {
        await api("/organization/transfer", "POST", { member_id: form.get("member_id"), password });
        onTransfer();
      } else if (action === "delete") {
        await api("/organization", "DELETE", { name: form.get("name"), password });
        onDelete();
      }
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }

  return <section className="panel owner-settings">
    <p className="kicker">Owner only</p><h2>Organization ownership</h2>
    {!action ? <>
      <p className="intro">{admins.length ? "Transfer ownership to another admin or permanently delete this workspace."
        : "To transfer ownership, first make another member an Admin."}</p>
      <div className="actions">
        <button disabled={!admins.length} onClick={() => setAction("transfer")}>Transfer ownership</button>
        <button className="delete-action" onClick={() => setAction("delete")}>Delete organization</button>
      </div>
    </> : <form onSubmit={confirm}>
      {action === "transfer" ? <>
        <p>You will become an Admin. Only the new Owner can transfer ownership back.</p>
        <label>New owner<select name="member_id" defaultValue="" required>
          <option value="" disabled>Select an admin</option>
          {admins.map(m => <option key={m.id} value={m.id}>{m.email}</option>)}
        </select></label>
      </> : <>
        <p className="notice">This permanently deletes all accounts, invitations, files and activity in this organization. This cannot be undone.</p>
        <label>Type <strong>{profile.organization}</strong> to confirm<input name="name" autoComplete="off" required /></label>
      </>}
      <label>Your password<input type="password" name="password" autoComplete="current-password" required /></label>
      {error && <p role="alert">{error}</p>}
      <div className="actions"><button disabled={busy} className={action === "delete" ? "delete-action" : "primary"}>
        {action === "delete" ? "Permanently delete organization" : "Confirm transfer"}</button>
        <button type="button" disabled={busy} onClick={() => { setAction(undefined); setError(""); }}>Cancel</button></div>
    </form>}
  </section>;
}
