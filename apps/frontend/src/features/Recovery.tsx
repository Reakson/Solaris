import { useState, type FormEvent } from "react";
import { Copy, Download, KeyRound, ShieldCheck } from "lucide-react";
import { message, type Profile } from "../api";
import { enableRecovery, newRecoveryCode, restoreRecovery } from "../crypto/recovery";

interface Props {
  profile: Profile;
  device?: CryptoKey;
  restored: boolean;
  onChange: (publicKey: string, easy: boolean) => void;
}

export function Recovery({ profile, device, restored, onChange }: Props) {
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [settingUp, setSettingUp] = useState(false);
  const active = profile.recovery_public_key;
  if (device && profile.password_unlock) return null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get("secret") ?? "");
    setBusy(true); setError("");
    try {
      if (device) {
        const publicKey = await enableRecovery(profile, device, code || value, !code);
        setCode("");
        onChange(publicKey, !code);
      } else if (active) {
        await restoreRecovery(profile, value);
        onChange(active, profile.password_unlock);
      }
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }

  if (!device) return <section className="recovery locked" aria-label="Locked vault">
    <KeyRound size={23} />
    <div>
      <h3>{active ? "Unlock your files" : "Finish setup on your original browser"}</h3>
      {active ? <form onSubmit={submit}>
        <label>{profile.password_unlock ? "Password" : "Recovery code"}
          <input name="secret" autoComplete={profile.password_unlock ? "current-password" : "off"}
            type="password" required maxLength={256} /></label>
        <button className="primary" disabled={busy}>{busy ? "Unlocking…" : profile.password_unlock ? "Unlock files" : "Restore vault"}</button>
        {!profile.password_unlock && <small>Lost your code? Create a replacement in the browser where you first enrolled.</small>}
      </form> : <>
        <p>In the browser where you can open your files, choose <strong>Enable easy sign-in</strong>. Then sign in here again.</p>
        <details><summary>Can’t find that browser?</summary>
          <p>Try the browser profile and web address you first used for {profile.email}. You’re now at {location.origin}.
            This account has no backup yet. If the original key is gone, these files can’t be restored with a password.</p>
        </details>
      </>}
      {error && <p role="alert">{error}</p>}
    </div>
  </section>;

  return <section className="recovery" aria-label="Vault recovery">
    <ShieldCheck size={22} />
    <div>
      <div className="row"><div>
        <h3>{restored ? "Vault restored on this browser" : active ? "Recovery is enabled" : "Open your files on other devices"}</h3>
        <p>{restored ? "Your key is saved in this browser profile. Keep your recovery code safe."
          : active ? "Use your saved code after signing in on another device."
          : "Set up once, then just sign in with your password."}</p>
      </div>
      {!restored && !code && !settingUp && <button onClick={() => { setSettingUp(true); setError(""); }}>
        Enable easy sign-in</button>}</div>
      {settingUp && <form onSubmit={submit}>
        <p>Anyone with your password will be able to unlock your files.{active && " This replaces your recovery code."}</p>
        <label>Current password<input name="secret" type="password" required maxLength={256} autoComplete="current-password" /></label>
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <button className="primary" disabled={busy}>{busy ? "Setting up…" : "Confirm"}</button>
          <button type="button" disabled={busy} onClick={() => setSettingUp(false)}>Cancel</button>
        </div>
      </form>}
      {!restored && !code && !settingUp && <button className="code-option" onClick={() => {
        setCode(newRecoveryCode()); setError(""); setCopied(false);
      }}>{active ? "Replace code" : "Use a recovery code instead"}</button>}
      {code && <form onSubmit={submit}>
        <p>Save this code in a password manager or offline. It won’t be shown again. Never share it.</p>
        {active && <p className="notice">Replacing the code disables the old code. Other restored browsers will need the new code when they refresh. Your original browser keeps access.</p>}
        <code>{code}</code>
        <div className="actions">
          <button type="button" onClick={async () => {
            try { await navigator.clipboard.writeText(code); setCopied(true); }
            catch { setError("Select and copy the code manually, or download it."); }
          }}><Copy size={15} />{copied ? "Copied" : "Copy code"}</button>
          <a download="solaris-recovery.txt" href={`data:text/plain;charset=utf-8,${code}`}><Download size={16} />Download code</a>
        </div>
        <label className="saved-code"><input type="checkbox" required />I saved my recovery code somewhere safe.</label>
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <button className="primary" disabled={busy}>{busy ? "Securing file keys…" : active ? "Confirm replacement" : "Enable recovery"}</button>
          <button type="button" disabled={busy} onClick={() => setCode("")}>Cancel</button>
        </div>
      </form>}
    </div>
  </section>;
}
