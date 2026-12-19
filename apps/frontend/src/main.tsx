import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { api, ApiError, message, type Profile } from "./api";
import { Auth } from "./features/Auth";
import { Organization } from "./features/Organization";
import { Vault } from "./features/Vault";
import { Brand } from "./components/Brand";
import { InvitationPage } from "./features/Invitation";
import { Home } from "./features/Home";
import "@fontsource-variable/manrope";
import "@fontsource/source-serif-4/latin-500-italic.css";
import "./styles.css";
import "./home.css";

function App() {
  const [hash, setHash] = useState(window.location.hash);
  const invite = new URLSearchParams(hash.slice(1)).get("invite");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    const changed = () => setHash(window.location.hash);
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);
  useEffect(() => {
    if (!profile) return;
    let active = true;
    const beat = () => {
      if (document.visibilityState === "visible") void api<Pick<Profile, "role">>("/presence", "POST").then(({role}) => {
        if (active && role !== profile.role) setProfile({ ...profile, role });
      }).catch(e => {
        if (active && e instanceof ApiError && e.status === 401) setProfile(null);
      });
    };
    beat();
    const timer = setInterval(beat, 30000);
    document.addEventListener("visibilitychange", beat);
    return () => { active = false; clearInterval(timer); document.removeEventListener("visibilitychange", beat); };
  }, [profile]);
  useEffect(() => {
    api<Profile>("/me").then(setProfile).catch(e => {
      if (!(e instanceof ApiError && e.status === 401)) setError(message(e));
    }).finally(() => setLoading(false));
  }, []);
  const teamView = profile?.role === "admin" && (hash === "#team" || hash === "#invite-teammate");
  const home = ["", "#", "#how-it-works", "#security", "#faq"].includes(hash);
  useEffect(() => {
    if (loading) return;
    const section = (teamView || (!profile && home)) && hash ? document.getElementById(hash.slice(1)) : null;
    if (section) section.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [hash, loading, home, teamView, profile?.id]);
  const authMode = hash === "#create" ? "create" : hash === "#join" ? "join" : "login";
  return <>{error && (!home || profile) && <p role="alert">{error}</p>}
    {loading ? <main className="opening" role="status"><Brand />Opening Solaris…</main> : invite ? <InvitationPage key={invite} token={invite} profile={profile}
      onLogin={setProfile} onLogout={() => setProfile(null)} leave={() => {
        history.replaceState(null, "", window.location.pathname + window.location.search); setHash("");
      }} /> : !profile ? home ? <Home /> : <Auth key={authMode} mode={authMode} onLogin={p => {
        setProfile(p); setError(""); location.hash = hash === "#team" || hash === "#invite-teammate" ? hash : "vault";
      }} /> :
       <div className="workbench"><aside className="workspace-rail"><Brand />
         <div className="rail-group"><p className="kicker">Workspace</p><nav className="workspace-nav" aria-label="Workspace sections">
           <a href="#vault" aria-current={!teamView ? "page" : undefined}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7V5h6l3 3h9v12H3V7Z"/></svg>File vault</a>
           {profile.role === "admin" && <a href="#team" aria-current={teamView ? "page" : undefined}><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5"/></svg>Team &amp; access</a>}
         </nav></div>
         <small className="rail-footer">Solaris · Organization vault</small></aside>
         <div className="work-area"><header className="workspace-bar"><div className="workspace-id"><small>Organization</small><h1>{profile.organization}</h1></div><div className="account">
         <span>{profile.email}</span><span className="badge">{profile.role}</span>
        <button onClick={async () => {
           try { await api("/logout", "POST"); setProfile(null); location.hash = "signin"; }
          catch (e) { setError(message(e)); }
        }}>Sign out</button></div></header>
         <main className="dashboard">
         {teamView && profile ? <Organization currentId={profile.id} /> : <Vault profile={profile} />}
       </main></div></div>}
  </>;
}
createRoot(document.getElementById("root")!).render(<App />);
