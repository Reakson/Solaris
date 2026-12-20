import { ArrowRight, ArrowUpRight, FileLock2, KeyRound, LockKeyhole, Mail, Plus, Share2, Users } from "lucide-react";
import { Brand, VaultDial } from "../components/Brand";

const steps = [
  { icon: FileLock2, title: "Encrypt before upload", detail: "Your browser encrypts each file and its name before sending it to storage." },
  { icon: Share2, title: "Share with the right people", detail: "Give a teammate access to one file at a time. Revoke future downloads whenever you need to." },
  { icon: Users, title: "Manage your team", detail: "Approve join requests, assign roles and see who requested a preview or download." },
];

const questions = [
  ["How do I join an existing team?", "Choose Accept invitation and paste the link from your email. Request access, then use the same link after an admin approves you to finish setting up your account."],
  ["Who can open my files?", "You and the teammates you grant access to can open a file on your enrolled browsers. An admin role alone does not give someone access to your files."],
  ["Can I sign in on another device?", "Yes. New accounts unlock files at sign-in by default. For an older account, choose Enable easy sign-in once in the browser where your files open. If you chose a separate recovery code instead, use it after signing in."],
  ["What happens when I revoke access?", "Solaris stops issuing new download links for that teammate. Existing links can work for up to 60 seconds, and copies already downloaded stay readable."],
];

export function Home() {
  return <div className="public-home">
    <header className="shell topbar">
      <Brand />
      <nav className="home-nav" aria-label="Main navigation">
        <a href="#how-it-works">How it works</a>
        <a href="#security">Security</a>
        <a href="#faq">FAQ</a>
      </nav>
      <a className="nav-signin" href="#signin">Sign in <ArrowUpRight size={17} /></a>
    </header>
    <main>
      <section className="shell hero-grid">
        <div className="hero-copy">
          <p className="kicker"><LockKeyhole size={15} /> Encrypted file sharing</p>
          <h1>Your team’s files.<br /><em>Your control.</em></h1>
          <p>Keep sensitive files in one encrypted vault. Choose who can open each file and when their access ends.</p>
          <div className="hero-actions">
            <button className="primary" onClick={() => { location.hash = "create"; }}>Create organization <ArrowRight size={19} /></button>
            <button onClick={() => { location.hash = "join"; }}><Mail size={18} /> Accept invitation</button>
          </div>
        </div>
        <img className="vault-art" src="/vault.svg" width="620" height="530" alt="" />
      </section>
      <section className="shell workflow" id="how-it-works" aria-label="How it works">
        {steps.map(({ icon: Icon, title, detail }) => <article key={title}>
          <div className="step-icon"><Icon size={24} strokeWidth={1.8} /></div>
          <div><h2>{title}</h2><p>{detail}</p></div>
        </article>)}
      </section>
      <section className="shell security" id="security">
        <div>
          <p className="kicker"><KeyRound size={16} /> Security</p>
          <h2>Your key stays in your browser.</h2>
          <p>Solaris encrypts files with AES-256-GCM. Your original private key stays on your device. Your browser can protect a separate backup key with your password or a recovery code.</p>
          <a href="#faq">What if I change devices? <ArrowRight size={17} /></a>
        </div>
        <VaultDial />
      </section>
      <section className="shell questions" id="faq">
        <h2>Frequently asked questions</h2>
        <div>{questions.map(([question, answer]) => <details key={question}>
          <summary>{question}<Plus size={20} /></summary>
          <p>{answer}</p>
        </details>)}</div>
      </section>
    </main>
    <footer className="shell shell-footer"><Brand /><a href="#">Back to top ↑</a></footer>
  </div>;
}
