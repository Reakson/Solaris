import { useEffect, useState } from "react";
import { api, message, type Member, type VaultFile } from "../api";
import { unwrap, wrapForMember } from "../crypto/envelope";

export function Sharing({ file, device }: { file: VaultFile; device: CryptoKey }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [grants, setGrants] = useState<string[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const path = `/files/${file.id}/grants`;
  useEffect(() => {
    let active = true;
    Promise.all([api<Member[]>("/members"), api<string[]>(path)]).then(([members, grants]) => {
      if (active) { setMembers(members.filter(m => m.id !== file.owner_id)); setGrants(grants); }
    }).catch(e => active && setError(message(e))).finally(() => active && setBusy(false));
    return () => { active = false; };
  }, [path, file.owner_id]);

  async function change(member: Member) {
    setBusy(true); setError("");
    try {
      if (grants.includes(member.id)) {
        await api(`${path}/${member.id}`, "DELETE");
      } else {
        const key = await unwrap(file, device, true);
        await api(`${path}/${member.id}`, "PUT", await wrapForMember(key, member.public_key, member.recovery_public_key));
      }
      setGrants(await api<string[]>(path));
    } catch (e) { setError(message(e)); } finally { setBusy(false); }
  }
  return <section className="inset"><h3>Manage file access</h3>
    {!members.length && !busy && !error && <p>No other members yet. Invite a teammate first.</p>}
    {members.map(m => <div className="row" key={m.id}><span>{m.email}
      {m.role === "auditor" && <small>Auditor · File access suspended</small>}</span>
      {(m.role !== "auditor" || grants.includes(m.id)) &&
        <button disabled={busy} onClick={() => change(m)}>{grants.includes(m.id) ? "Revoke" : "Grant access"}</button>}
    </div>)}
    {error && <p role="alert">{error}</p>}
  </section>;
}
