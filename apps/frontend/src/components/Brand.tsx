export function Brand() {
  return <span className="brand">
    <img src="/solaris-shield.svg" width="40" height="40" alt="" />Solaris
  </span>;
}

export function VaultDial() {
  return <svg className="vault-dial" viewBox="0 0 480 248" fill="none" aria-hidden="true">
    <defs>
      <radialGradient id="dial-face" cx=".38" cy=".22" r=".9">
        <stop stopColor="#465566" /><stop offset=".65" stopColor="#263746" /><stop offset="1" stopColor="#162533" />
      </radialGradient>
      <linearGradient id="dial-rim" x2=".8" y2="1">
        <stop stopColor="#f8cf99" /><stop offset=".44" stopColor="#95816e" /><stop offset=".7" stopColor="#3a4751" /><stop offset="1" stopColor="#c3a280" />
      </linearGradient>
    </defs>
    <g stroke="#c19d75" opacity=".45">
      <path d="M8 124h97m270 0h97M46 120v8m388-8v8" />
      <circle cx="240" cy="124" r="113" strokeDasharray="1 6" />
    </g>
    <circle cx="240" cy="128" r="102" fill="#101e29" />
    <circle cx="240" cy="124" r="101" fill="url(#dial-face)" stroke="url(#dial-rim)" strokeWidth="3" />
    <g transform="translate(240 124)" stroke="#d9b68c">
      {Array.from({length: 60}, (_, i) => <path key={i} transform={`rotate(${i * 6})`}
        d={i % 5 === 0 ? "M0 -92v12" : "M0 -92v5"} strokeWidth={i % 5 === 0 ? 2.4 : 1} />)}
      <circle r="71" stroke="#172632" strokeWidth="8" />
      <circle r="71" stroke="url(#dial-rim)" strokeWidth="1.5" />
      <path d="m0-97-4-7h8z" fill="#ffc892" stroke="none" />
    </g>
    <image href="/solaris-shield.svg" x="196" y="80" width="88" height="88" />
  </svg>;
}
