import { Brand } from "../components/Brand";

export function Home() {
  return <div className="public-home">
    <header className="shell topbar"><Brand /><nav className="home-nav" aria-label="Main navigation">
      <a href="#how-it-works">How it works</a><a className="nav-signin" href="#signin">Sign in</a>
    </nav></header>
    <main>
      <section className="landing-hero"><div className="shell hero-grid">
        <div className="hero-copy"><p className="kicker">Encrypted file sharing for teams</p>
          <h1>Your team’s files.<br /><em>Your control.</em></h1>
          <p>Keep confidential documents in one encrypted workspace. Share a file with a teammate and decide when their access ends.</p>
          <div className="hero-actions"><button className="primary" onClick={() => {location.hash = "create";}}>Create organization</button>
            <button onClick={() => {location.hash = "join";}}>Accept invitation</button></div>
        </div>
        <figure className="preview-stage" aria-label="Illustration of a Solaris workspace with sample files">
          <div className="preview-window" aria-hidden="true">
            <div className="preview-bar"><Brand /><span>Workspace preview</span></div>
            <div className="preview-body"><p className="kicker">Design studio</p><h2>File vault</h2>
              <div className="sample-file"><i>PDF</i><strong>Client agreement.pdf</strong><span>Shared</span></div>
              <div className="sample-file"><i>CSV</i><strong>Project budget.csv</strong><span>Private</span></div>
              <div className="sample-file"><i>TXT</i><strong>Meeting notes.txt</strong><span>Private</span></div>
            </div>
          </div>
          <figcaption><img src="/solaris-shield.svg" width="28" height="28" alt="" /><div><strong>Device-side encryption</strong><small>Files and filenames</small></div></figcaption>
        </figure>
      </div></section>
      <section className="shell workflow" id="how-it-works"><p className="kicker">How Solaris works</p>
        <h2>From a private file to a shared workspace.</h2>
        <div className="workflow-grid">
          <article><span>01 / STORE</span><h3>Encrypt before upload</h3><p>Your browser encrypts each file before sending it to storage. Its private device key stays on your device.</p></article>
          <article><span>02 / SHARE</span><h3>Choose the recipient</h3><p>Grant a teammate access to a specific file. Revoke access to stop new downloads.</p></article>
          <article><span>03 / MANAGE</span><h3>Run your team</h3><p>Invite by email, approve join requests, and manage member roles from the team dashboard.</p></article>
        </div>
      </section>
    </main><footer className="shell shell-footer"><span>Solaris · Organization vault</span><span>Local pilot</span></footer>
  </div>;
}
