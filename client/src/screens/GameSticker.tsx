import type { GameKind } from "../types";

function Smile() {
  return <g fill="#392e29" stroke="none">
    <circle cx="23" cy="32" r="2" /><circle cx="37" cy="32" r="2" />
    <path d="M27 35q3 4 6 0" fill="none" stroke="#392e29" strokeWidth="2" />
    <path stroke="#ff998d" strokeWidth="3" d="M19 36h3m16 0h3" />
  </g>;
}

type StickerKind = GameKind | "daily";

function Sticker({ kind }: { kind: StickerKind }) {
  switch (kind) {
    case "daily": return <>
      <rect x="7" y="10" width="46" height="43" rx="9" fill="#fffdf3"/>
      <path d="M7 23v-4a9 9 0 0 1 9-9h28a9 9 0 0 1 9 9v4Z" fill="#ff9075"/>
      <path d="M19 6v9M41 6v9" strokeWidth="4"/>
      <g transform="translate(-3 4)"><Smile/></g>
      <path d="m47 36 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1Z" fill="#ffda60" strokeWidth="2"/>
    </>;
    case "tic": return <>
      <rect x="8" y="8" width="44" height="44" rx="11" fill="#fffdf3"/>
      <path d="M30 13v34M13 30h34" stroke="#d2c3af" strokeWidth="2"/>
      <path d="M15 15l9 9m0-9-9 9m21 12 9 9m0-9-9 9" stroke="#398287" strokeWidth="4"/>
      <g stroke="#ed6851" strokeWidth="4"><circle cx="40" cy="20" r="5.5"/><circle cx="20" cy="40" r="5.5"/></g>
    </>;
    case "gomoku": return <>
      <rect x="7" y="7" width="46" height="46" rx="10" fill="#ffd080"/>
      <path d="M16 11v38M30 11v38M44 11v38M11 16h38M11 30h38M11 44h38" stroke="#a76336" strokeWidth="1.5"/>
      {[16,30,44].map(x => <g key={x}><circle cx={x} cy={x} r="6.6" fill="#473932"/><circle cx={x-2} cy={x-2} r="1.7" fill="white" stroke="none"/></g>)}
      <circle cx="16" cy="44" r="6.6" fill="white"/><circle cx="44" cy="16" r="6.6" fill="white"/>
    </>;
    case "balance": return <>
      <path fill="#94d7fd" d="M38 22q18 0 18 14 0 7-6 11l2 8-11-5q-20 1-20-14 0-14 17-14Z"/>
      <path fill="#fff" d="M25 6C1 6-2 31 11 37l-2 9 12-6C52 43 54 6 25 6Z"/>
      <path fill="#ff7792" d="M25 32C5 20 21 11 25 19c5-8 20 1 0 13Z"/>
    </>;
    case "wheel": return <>
      <path d="M29 27 51 6M35 29 56 13" strokeWidth="3"/>
      <path d="M8 31a12 12 0 0 1 12-12q8-12 18-1 14-1 14 13" fill="#ffde6e"/>
      <path d="M16 28q4-11 12-4t12-1" stroke="#ed8351"/>
      <path fill="#fffdf6" d="M6 29h48q-2 22-24 22T6 29Z"/>
      <g transform="translate(0 4)"><Smile/></g>
    </>;
    case "baseball": return <>
      <circle cx="30" cy="30" r="23" fill="#fffefa"/>
      <g stroke="#ef705d" strokeWidth="2">
        <path d="M12 17q18 3 25-8M23 51q6-14 24-12M17 15l-1 5m8-5 1 5m4-8 3 4m-4 27 4 4m2-8 2 5m5-8 1 6"/>
      </g>
      <g transform="translate(0 -3)"><Smile/></g>
    </>;
    case "word": return <>
      <g transform="rotate(-10 21 22)">
        <rect x="5" y="6" width="30" height="32" rx="7" fill="#fffdf6"/>
        <path d="M12 15h12v13" strokeWidth="4"/>
      </g>
      <g transform="rotate(12 39 38)">
        <rect x="25" y="23" width="30" height="31" rx="7" fill="#ffdb6b"/>
        <path d="M38 31v15m0-8h7" strokeWidth="4"/>
      </g>
    </>;
    case "profile": return <>
      <path fill="#fff9ed" d="M9 26 10 9q0-4 4-1l11 8q8-2 14 0l9-8q4-3 4 2l-1 17C65 58-5 59 9 26Z"/>
      <path d="M12 12 22 19 12 23Z" fill="#ffaf76" stroke="none"/>
      <Smile/>
      <path d="M45 39 55 51" strokeWidth="7"/>
      <circle cx="39" cy="32" r="10" fill="#a6e4ff" fillOpacity=".55" strokeWidth="3"/>
      <path d="m34 31 4-4" stroke="white"/>
    </>;
    case "darts": return <>
      <circle cx="27" cy="33" r="22" fill="#ff7967"/>
      <circle cx="27" cy="33" r="15" fill="white"/>
      <circle cx="27" cy="33" r="7" fill="#ff7967"/>
      <path d="m27 33 22-22" strokeWidth="4"/>
      <path d="m41 19 1-8 9-8 1 7 6 1-9 9Z" fill="#83dccc"/>
    </>;
    case "yacht": return <>
      <rect x="9" y="9" width="42" height="43" rx="10" fill="#ffb553"/>
      <rect x="9" y="6" width="42" height="40" rx="10" fill="#fffaf0"/>
      <g fill="#41322b" stroke="none">
        {[19,41].map(x => <g key={x}><circle cx={x} cy="16" r="4"/><circle cx={x} cy="36" r="4"/></g>)}
        <circle cx="30" cy="26" r="4.5" fill="#fa7058"/>
      </g>
    </>;
  }
}

export function GameSticker({ kind }: { kind: StickerKind }) {
  return <svg className="game-sticker" aria-hidden="true" viewBox="0 0 60 60" fill="none"
    stroke="#392e29" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round">
    <Sticker kind={kind}/>
  </svg>;
}
