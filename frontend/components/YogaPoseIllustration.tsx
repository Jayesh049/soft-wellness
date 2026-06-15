"use client";

const CLR = {
  asana:     "var(--acc)",
  pranayama: "var(--acc2)",
  walk:      "var(--gold)",
  default:   "var(--txt3)"
};

function Base({ c, children }: { c: string; children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 100 100"
      width={72}
      height={72}
      fill="none"
      stroke={c}
      strokeWidth={3.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

// ── Asana poses ────────────────────────────────────────────────────────────

function Tadasana({ c }: { c: string }) {
  return (
    <Base c={c}>
      <circle cx={50} cy={13} r={9} />
      <line x1={50} y1={22} x2={50} y2={62} />
      <polyline points="50,33 32,50 28,64" />
      <polyline points="50,33 68,50 72,64" />
      <polyline points="50,62 42,80 38,95" />
      <polyline points="50,62 58,80 62,95" />
    </Base>
  );
}

function Shavasana({ c }: { c: string }) {
  return (
    <Base c={c}>
      <circle cx={14} cy={45} r={9} />
      <line x1={23} y1={45} x2={84} y2={45} />
      <polyline points="36,45 34,60 30,70" />
      <polyline points="58,45 56,60 52,70" />
      <polyline points="84,45 87,60 84,70" />
      <polyline points="84,45 81,58 78,68" />
    </Base>
  );
}

function Vrikshasana({ c }: { c: string }) {
  return (
    <Base c={c}>
      <circle cx={50} cy={11} r={9} />
      <line x1={50} y1={20} x2={50} y2={66} />
      <polyline points="50,28 30,8" />
      <polyline points="50,28 70,8" />
      <polyline points="50,66 48,85 46,95" />
      <polyline points="50,66 66,76 72,82" />
    </Base>
  );
}

function Paschimottanasana({ c }: { c: string }) {
  return (
    <Base c={c}>
      <circle cx={22} cy={40} r={9} />
      <line x1={31} y1={43} x2={64} y2={58} />
      <line x1={64} y1={58} x2={90} y2={62} />
      <line x1={90} y1={58} x2={90} y2={66} />
      <polyline points="36,48 70,62" />
      <polyline points="38,54 70,66" />
    </Base>
  );
}

function Mandukasana({ c }: { c: string }) {
  return (
    <Base c={c}>
      <circle cx={50} cy={22} r={9} />
      <line x1={50} y1={31} x2={50} y2={62} />
      <polyline points="36,52 44,56 56,56 64,52" />
      <polyline points="50,62 28,76 18,84" />
      <polyline points="50,62 72,76 82,84" />
    </Base>
  );
}

function Bhujangasana({ c }: { c: string }) {
  return (
    <Base c={c}>
      <circle cx={82} cy={26} r={9} />
      <path d="M73,33 Q55,36 40,50 Q28,60 16,65" />
      <line x1={64} y1={50} x2={63} y2={72} />
      <line x1={74} y1={44} x2={73} y2={66} />
      <line x1={16} y1={65} x2={8} y2={70} />
      <line x1={16} y1={65} x2={10} y2={60} />
    </Base>
  );
}

function Dhanurasana({ c }: { c: string }) {
  return (
    <Base c={c}>
      <circle cx={20} cy={32} r={9} />
      <path d="M29,36 Q50,18 70,28 Q80,36 74,54" />
      <path d="M74,54 Q82,36 68,22" />
      <line x1={29} y1={42} x2={68} y2={22} />
      <line x1={32} y1={50} x2={71} y2={30} />
    </Base>
  );
}

function ArdhaMatsyendrasana({ c }: { c: string }) {
  return (
    <Base c={c}>
      <circle cx={50} cy={20} r={9} />
      <line x1={50} y1={29} x2={48} y2={62} />
      <polyline points="50,36 28,28 20,20" />
      <polyline points="50,36 70,50 74,62" />
      <polyline points="48,62 30,74 22,80" />
      <polyline points="48,62 64,72 70,80" />
    </Base>
  );
}

function Gomukhasana({ c }: { c: string }) {
  return (
    <Base c={c}>
      <circle cx={50} cy={18} r={9} />
      <line x1={50} y1={27} x2={50} y2={62} />
      <polyline points="50,32 34,22 28,30 38,50" />
      <polyline points="50,38 66,28 72,36 62,52" />
      <polyline points="50,62 32,76 26,86" />
      <polyline points="50,62 68,76 74,86" />
    </Base>
  );
}

function SetuBandhasana({ c }: { c: string }) {
  return (
    <Base c={c}>
      <circle cx={12} cy={56} r={9} />
      <path d="M21,56 Q30,52 40,40 Q52,26 64,36 Q76,44 82,56" />
      <line x1={82} y1={56} x2={88} y2={68} />
      <line x1={82} y1={56} x2={78} y2={68} />
      <line x1={21} y1={56} x2={26} y2={70} />
      <line x1={21} y1={56} x2={18} y2={70} />
    </Base>
  );
}

function Pawanmuktasana({ c }: { c: string }) {
  return (
    <Base c={c}>
      <circle cx={14} cy={46} r={9} />
      <line x1={23} y1={46} x2={56} y2={46} />
      <path d="M56,46 Q62,30 56,20 Q44,16 38,26 Q32,36 38,46" />
      <line x1={30} y1={36} x2={16} y2={44} />
      <line x1={32} y1={42} x2={18} y2={50} />
    </Base>
  );
}

function Makarasana({ c }: { c: string }) {
  return (
    <Base c={c}>
      <circle cx={85} cy={38} r={9} />
      <line x1={76} y1={42} x2={18} y2={52} />
      <line x1={72} y1={38} x2={60} y2={26} />
      <line x1={68} y1={44} x2={56} y2={32} />
      <line x1={18} y1={52} x2={10} y2={58} />
      <line x1={18} y1={52} x2={8} y2={48} />
    </Base>
  );
}

function Balasana({ c }: { c: string }) {
  return (
    <Base c={c}>
      <circle cx={82} cy={62} r={9} />
      <path d="M73,62 Q60,56 46,64 Q36,70 32,76" />
      <path d="M46,64 Q34,54 22,56" />
      <polyline points="22,56 10,58 8,64" />
      <line x1={32} y1={76} x2={24} y2={80} />
      <line x1={32} y1={76} x2={28} y2={84} />
    </Base>
  );
}

function ViparitaKarani({ c }: { c: string }) {
  return (
    <Base c={c}>
      <circle cx={50} cy={90} r={9} />
      <line x1={50} y1={81} x2={50} y2={60} />
      <polyline points="50,70 30,80 20,88" />
      <polyline points="50,70 70,80 80,88" />
      <line x1={42} y1={60} x2={40} y2={20} />
      <line x1={58} y1={60} x2={60} y2={20} />
    </Base>
  );
}

// ── Pranayama poses ────────────────────────────────────────────────────────

function AnulomVilom({ c }: { c: string }) {
  return (
    <Base c={c}>
      <circle cx={50} cy={14} r={9} />
      <line x1={50} y1={23} x2={50} y2={60} />
      <path d="M50,60 Q34,72 24,78" />
      <path d="M50,60 Q66,72 76,78" />
      <polyline points="50,36 68,26 72,18" />
      <line x1={72} y1={18} x2={70} y2={14} />
      <polyline points="50,36 32,48 28,62" />
    </Base>
  );
}

function Kapalabhati({ c }: { c: string }) {
  return (
    <Base c={c}>
      <circle cx={50} cy={14} r={9} />
      <line x1={50} y1={23} x2={50} y2={60} />
      <path d="M50,60 Q34,72 24,78" />
      <path d="M50,60 Q66,72 76,78" />
      <polyline points="50,36 30,48 24,60" />
      <circle cx={24} cy={60} r={4} />
      <polyline points="50,36 70,48 76,60" />
      <circle cx={76} cy={60} r={4} />
    </Base>
  );
}

function Bhramari({ c }: { c: string }) {
  return (
    <Base c={c}>
      <circle cx={50} cy={14} r={9} />
      <line x1={50} y1={23} x2={50} y2={60} />
      <path d="M50,60 Q34,72 24,78" />
      <path d="M50,60 Q66,72 76,78" />
      <polyline points="50,30 34,20 26,14" />
      <polyline points="50,30 66,20 74,14" />
    </Base>
  );
}

function Ujjayi({ c }: { c: string }) {
  return (
    <Base c={c}>
      <circle cx={50} cy={14} r={9} />
      <line x1={50} y1={23} x2={50} y2={60} />
      <path d="M50,60 Q34,72 24,78" />
      <path d="M50,60 Q66,72 76,78" />
      <polyline points="50,36 30,50 26,62" />
      <polyline points="50,36 70,50 74,62" />
      <path d="M26,62 Q50,70 74,62" />
    </Base>
  );
}

function NadiShodhana({ c }: { c: string }) {
  return (
    <Base c={c}>
      <circle cx={50} cy={14} r={9} />
      <line x1={50} y1={23} x2={50} y2={60} />
      <path d="M50,60 Q34,72 24,78" />
      <path d="M50,60 Q66,72 76,78" />
      <polyline points="50,36 66,24 70,14" />
      <polyline points="50,36 30,52 26,66" />
      <circle cx={26} cy={66} r={4} />
    </Base>
  );
}

function Sitali({ c }: { c: string }) {
  return (
    <Base c={c}>
      <circle cx={50} cy={14} r={9} />
      <line x1={50} y1={23} x2={50} y2={60} />
      <path d="M50,60 Q34,72 24,78" />
      <path d="M50,60 Q66,72 76,78" />
      <polyline points="50,36 32,48 28,60" />
      <polyline points="50,36 68,48 72,60" />
      <ellipse cx={50} cy={26} rx={5} ry={3} />
    </Base>
  );
}

function Bhastrika({ c }: { c: string }) {
  return (
    <Base c={c}>
      <circle cx={50} cy={14} r={9} />
      <line x1={50} y1={23} x2={50} y2={60} />
      <path d="M50,60 Q34,72 24,78" />
      <path d="M50,60 Q66,72 76,78" />
      <polyline points="50,36 36,18 30,8" />
      <polyline points="50,36 64,18 70,8" />
    </Base>
  );
}

function Meditation({ c }: { c: string }) {
  return (
    <Base c={c}>
      <circle cx={50} cy={14} r={9} />
      <line x1={50} y1={23} x2={50} y2={60} />
      <path d="M50,60 Q34,72 24,78" />
      <path d="M50,60 Q66,72 76,78" />
      <polyline points="50,36 30,50 24,62" />
      <polyline points="50,36 70,50 76,62" />
      <path d="M24,62 Q50,70 76,62" />
      <circle cx={38} cy={64} r={3} />
      <circle cx={62} cy={64} r={3} />
    </Base>
  );
}

// ── Walking ────────────────────────────────────────────────────────────────

function Walking({ c }: { c: string }) {
  return (
    <Base c={c}>
      <circle cx={45} cy={12} r={9} />
      <line x1={45} y1={21} x2={46} y2={58} />
      <polyline points="46,32 64,20 70,10" />
      <polyline points="46,32 28,44 24,58" />
      <polyline points="46,58 60,76 66,90" />
      <polyline points="46,58 34,72 28,88" />
    </Base>
  );
}

// ── Lookup map ─────────────────────────────────────────────────────────────

type PoseComp = ({ c }: { c: string }) => React.JSX.Element;
type PoseType = "asana" | "pranayama" | "walk";

const POSE_MAP: Record<string, { Comp: PoseComp; type: PoseType }> = {
  shavasana:              { Comp: Shavasana,           type: "asana" },
  "yoga-nidra":           { Comp: Shavasana,           type: "pranayama" },
  tadasana:               { Comp: Tadasana,            type: "asana" },
  vrikshasana:            { Comp: Vrikshasana,         type: "asana" },
  paschimottanasana:      { Comp: Paschimottanasana,   type: "asana" },
  mandukasana:            { Comp: Mandukasana,         type: "asana" },
  bhujangasana:           { Comp: Bhujangasana,        type: "asana" },
  dhanurasana:            { Comp: Dhanurasana,         type: "asana" },
  "ardha-matsyendrasana": { Comp: ArdhaMatsyendrasana, type: "asana" },
  gomukhasana:            { Comp: Gomukhasana,         type: "asana" },
  "setu-bandhasana":      { Comp: SetuBandhasana,      type: "asana" },
  pawanmuktasana:         { Comp: Pawanmuktasana,      type: "asana" },
  makarasana:             { Comp: Makarasana,          type: "asana" },
  balasana:               { Comp: Balasana,            type: "asana" },
  "viparita-karani":      { Comp: ViparitaKarani,      type: "asana" },
  "anulom-vilom":         { Comp: AnulomVilom,         type: "pranayama" },
  anulomvilom:            { Comp: AnulomVilom,         type: "pranayama" },
  kapalabhati:            { Comp: Kapalabhati,         type: "pranayama" },
  bhramari:               { Comp: Bhramari,            type: "pranayama" },
  ujjayi:                 { Comp: Ujjayi,              type: "pranayama" },
  "nadi-shodhana":        { Comp: NadiShodhana,        type: "pranayama" },
  nadishodhana:           { Comp: NadiShodhana,        type: "pranayama" },
  sitali:                 { Comp: Sitali,              type: "pranayama" },
  sheetali:               { Comp: Sitali,              type: "pranayama" },
  bhastrika:              { Comp: Bhastrika,           type: "pranayama" },
  walking:                { Comp: Walking,             type: "walk" },
  "brisk-walking":        { Comp: Walking,             type: "walk" },
  briskwalking:           { Comp: Walking,             type: "walk" },
  meditation:             { Comp: Meditation,          type: "pranayama" },
};

function normKey(name: string): string {
  return name.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z-]/g, "");
}

function guessType(name: string): PoseType {
  const n = name.toLowerCase();
  if (n.includes("pranayama") || n.includes("breath") || n.includes("nadi") ||
      n.includes("kapala") || n.includes("anulom") || n.includes("bhramari") ||
      n.includes("ujjayi") || n.includes("sitali") || n.includes("bhastrika") ||
      n.includes("nidra") || n.includes("meditation") || n.includes("dhyan")) return "pranayama";
  if (n.includes("walk") || n.includes("jog") || n.includes("run")) return "walk";
  return "asana";
}

export function YogaPoseIllustration({ name }: { name: string }) {
  const key = normKey(name);
  const match = POSE_MAP[key] ??
    Object.entries(POSE_MAP).find(([k]) => key.includes(k) || k.includes(key.slice(0, 8)))?.[1];

  const type: PoseType = match?.type ?? guessType(name);
  const color = CLR[type];
  const label = type === "pranayama" ? "breathing" : type === "walk" ? "movement" : "asana";

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 4,
        padding: "8px 4px 4px"
      }}
    >
      {match ? (
        <match.Comp c={color} />
      ) : (
        <div
          style={{
            width: 72,
            height: 72,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 36,
            borderRadius: 12,
            border: `1.5px solid ${color}40`,
            background: `${color}12`
          }}
        >
          {type === "pranayama" ? "🌬️" : type === "walk" ? "🚶" : "🧘"}
        </div>
      )}
      <span
        style={{
          fontSize: 9,
          color,
          letterSpacing: ".06em",
          textTransform: "uppercase",
          fontWeight: 600,
          opacity: 0.8
        }}
      >
        {label}
      </span>
    </div>
  );
}
