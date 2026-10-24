/**
 * Yoga Library Card — Form panel: solid sage silhouette + annotated cues.
 * Matches the Bridge Pose mockup (filled figure, dotted leaders, short labels).
 */
import type { CSSProperties, ReactElement } from "react";

const FILL = "#5b7052";
const MAT = "rgba(91, 112, 82, 0.18)";

export type FormCue = {
  label: string;
  /** Label position as % of the form panel (0–100). */
  lx: number;
  ly: number;
  /** Body anchor the dotted line points to (%). */
  bx: number;
  by: number;
  align?: "left" | "right" | "center";
};

type SilFn = () => ReactElement;

/* ── Solid silhouettes (viewBox 0 0 100 120) ───────────────────────────── */

const silMountain: SilFn = () => (
  <svg viewBox="0 0 100 120" aria-hidden focusable="false">
    <ellipse cx="50" cy="114" rx="26" ry="2.5" fill={MAT} />
    {/* head */}
    <ellipse cx="50" cy="16" rx="6.5" ry="7.5" fill={FILL} />
    {/* neck */}
    <rect x="46.5" y="22" width="7" height="6" rx="2" fill={FILL} />
    {/* torso */}
    <path d="M41 28c0 0 3 3 9 3s9-3 9-3v30c0 2.5-3.5 5-9 5s-9-2.5-9-5V28z" fill={FILL} />
    {/* arms straight overhead — match Mountain photo */}
    <path d="M42 30v-2c0-1-0.5-2-1.5-2.2L37 8.5c-0.4-1.2 0.6-2.3 1.8-2.1L42 7.2c1.2 0.2 2 1.2 2 2.4V32h-2z" fill={FILL} />
    <path d="M58 30v-2c0-1 0.5-2 1.5-2.2L63 8.5c0.4-1.2-0.6-2.3-1.8-2.1L58 7.2c-1.2 0.2-2 1.2-2 2.4V32h2z" fill={FILL} />
    {/* hands */}
    <ellipse cx="39.2" cy="6.2" rx="3" ry="3.6" fill={FILL} />
    <ellipse cx="60.8" cy="6.2" rx="3" ry="3.6" fill={FILL} />
    {/* hips + legs */}
    <path
      d="M41 60c0 0 3 3.5 9 3.5s9-3.5 9-3.5l3.5 48c0 2-2 3.5-4 3.5h-3.5c-1.6 0-2.6-1-3-2.6L50 78l-1.5 31.4c-0.4 1.6-1.4 2.6-3 2.6H42c-2 0-4-1.5-4-3.5L41 60z"
      fill={FILL}
    />
  </svg>
);

const silBridge: SilFn = () => (
  <svg viewBox="0 0 100 120" aria-hidden focusable="false">
    <ellipse cx="50" cy="112" rx="36" ry="3" fill={MAT} />
    {/* supine arch — side view */}
    <ellipse cx="22" cy="78" rx="7" ry="6" fill={FILL} />
    <path
      d="M28 78c8-2 18-22 32-28 10-4 18-2 22 6 2 4 2 10-2 14-6 6-16 8-28 6-14-2-22 4-24 10l-4-2c2-8 8-12 18-14 10-2 20-4 24-8 2-2 2-5 0-7-4-4-10-5-18-2-12 5-22 22-28 26z"
      fill={FILL}
    />
    {/* thighs / knees up */}
    <path d="M62 56c6 2 14 18 16 32 1 4-1 6-4 6h-3c-2 0-3-1-4-3L62 70z" fill={FILL} />
    <path d="M74 92c2 0 8 2 10 6 1 2 0 4-2 4h-8c-2 0-3-2-2-4 1-2 2-4 2-6z" fill={FILL} />
    {/* arms under back */}
    <path d="M36 82c8 2 18 2 26-2 2-1 2 2 0 3-8 4-18 5-28 2z" fill={FILL} />
  </svg>
);

const silCobra: SilFn = () => (
  <svg viewBox="0 0 100 120" aria-hidden focusable="false">
    <ellipse cx="50" cy="112" rx="36" ry="3" fill={MAT} />
    <ellipse cx="72" cy="42" rx="7" ry="7" fill={FILL} />
    <path
      d="M68 48c-4 8-14 18-28 28-8 6-18 10-28 12v-8c8-2 16-6 22-12 10-10 18-20 22-28 1 0 8 2 12 8z"
      fill={FILL}
    />
    <path d="M40 78c12 2 28 2 40-2v8c-12 4-28 5-42 2z" fill={FILL} />
    <path d="M58 58c-2 4-6 6-10 6 0-2 2-6 4-8 2 0 4 0 6 2z" fill={FILL} />
  </svg>
);

const silSeatedFold: SilFn = () => (
  <svg viewBox="0 0 100 120" aria-hidden focusable="false">
    <ellipse cx="50" cy="112" rx="36" ry="3" fill={MAT} />
    <ellipse cx="38" cy="48" rx="7" ry="7" fill={FILL} />
    <path d="M34 54c4 6 10 10 18 12 2 0 4 8 4 14H28c0-8 2-16 6-26z" fill={FILL} />
    <path d="M42 78h40c2 0 4 2 4 4s-2 4-4 4H38c-2 0-2-2-2-4 0-2 2-4 6-4z" fill={FILL} />
    <path d="M44 56c10 4 22 10 30 20 2 2 0 6-2 4-8-8-18-14-28-18z" fill={FILL} />
  </svg>
);

const silTwist: SilFn = () => (
  <svg viewBox="0 0 100 120" aria-hidden focusable="false">
    <ellipse cx="50" cy="112" rx="28" ry="3" fill={MAT} />
    <ellipse cx="48" cy="22" rx="7" ry="8" fill={FILL} />
    <path d="M42 30c0 0 3 4 8 4s8-4 8-4v26c0 2-3 4-8 4s-8-2-8-4V30z" fill={FILL} />
    <path d="M50 40c10 2 18 6 22 10-2 2-6 2-10 0-4-2-8-4-12-6z" fill={FILL} />
    <path d="M50 48c-8 2-14 6-16 10 2 1 6 0 10-2 4-2 6-4 6-8z" fill={FILL} />
    <path d="M34 78h32c2 0 4 2 4 4s-2 4-4 4H34c-2 0-4-2-4-4s2-4 4-4z" fill={FILL} />
    <path d="M58 60v20h-6V62z" fill={FILL} />
  </svg>
);

const silTree: SilFn = () => (
  <svg viewBox="0 0 100 120" aria-hidden focusable="false">
    <ellipse cx="50" cy="112" rx="22" ry="3" fill={MAT} />
    <ellipse cx="50" cy="16" rx="7" ry="8" fill={FILL} />
    <path d="M43 24c0 0 3 4 7 4s7-4 7-4v30c0 2-3 4-7 4s-7-2-7-4V24z" fill={FILL} />
    <path d="M43 32c-4-2-10-4-12-12 2-1 6 0 10 4 3 3 4 6 2 8z" fill={FILL} />
    <path d="M57 32c4-2 10-4 12-12-2-1-6 0-10 4-3 3-4 6-2 8z" fill={FILL} />
    <path d="M50 58v46c0 2-2 4-5 4h-2c-2 0-4-2-4-4V62z" fill={FILL} />
    <path d="M50 62c-8 4-14 10-14 14 0 2 2 3 4 2 4-2 8-6 10-12z" fill={FILL} />
  </svg>
);

const silWarrior: SilFn = () => (
  <svg viewBox="0 0 100 120" aria-hidden focusable="false">
    <ellipse cx="50" cy="112" rx="36" ry="3" fill={MAT} />
    <ellipse cx="42" cy="18" rx="7" ry="8" fill={FILL} />
    <path d="M36 26c0 0 2 4 7 4s7-4 7-4v28c0 2-3 4-7 4s-7-2-7-4V26z" fill={FILL} />
    <path d="M36 32c-2-4-6-12-8-18 2-1 5 0 8 6 2 4 2 8 0 12z" fill={FILL} />
    <path d="M50 32c2-4 6-12 8-18-2-1-5 0-8 6-2 4-2 8 0 12z" fill={FILL} />
    <path d="M43 56c6 2 16 12 20 28 1 4-1 8-4 8h-3c-2 0-3-2-4-4L46 70z" fill={FILL} />
    <path d="M40 58c-6 6-12 16-14 30-1 4 1 6 4 6h3c2 0 3-2 3-4l4-28z" fill={FILL} />
  </svg>
);

const silLunge: SilFn = () => (
  <svg viewBox="0 0 100 120" aria-hidden focusable="false">
    <ellipse cx="50" cy="112" rx="36" ry="3" fill={MAT} />
    <ellipse cx="44" cy="20" rx="7" ry="8" fill={FILL} />
    <path d="M38 28c0 0 2 4 7 4s7-4 7-4v24c0 2-3 4-7 4s-7-2-7-4V28z" fill={FILL} />
    <path d="M38 34c-2-4-5-12-7-18 2-1 5 1 8 7 2 4 2 8-1 11z" fill={FILL} />
    <path d="M52 34c2-4 5-12 7-18-2-1-5 1-8 7-2 4-2 8 1 11z" fill={FILL} />
    <path d="M45 54c8 4 18 16 22 30 1 4-1 8-5 8h-3c-2 0-3-2-4-4L48 68z" fill={FILL} />
    <path d="M42 56c-4 8-8 20-8 36h8c0-12 2-22 6-30z" fill={FILL} />
  </svg>
);

const silBow: SilFn = () => (
  <svg viewBox="0 0 100 120" aria-hidden focusable="false">
    <ellipse cx="50" cy="112" rx="32" ry="3" fill={MAT} />
    <ellipse cx="28" cy="48" rx="7" ry="7" fill={FILL} />
    <path
      d="M34 52c8-2 20 2 30 12 6 6 10 14 10 22-2 0-6-2-8-6-4-8-10-16-18-20-6-3-12-4-18-4 0-2 2-4 4-4z"
      fill={FILL}
    />
    <path d="M68 78c2 6 0 14-4 18-2 0-4-4-4-8 2-4 4-8 8-10z" fill={FILL} />
    <path d="M40 58c8 8 16 18 18 28-4 0-10-6-14-14-2-4-4-8-4-14z" fill={FILL} />
  </svg>
);

const silChild: SilFn = () => (
  <svg viewBox="0 0 100 120" aria-hidden focusable="false">
    <ellipse cx="50" cy="112" rx="32" ry="3" fill={MAT} />
    <ellipse cx="28" cy="70" rx="7" ry="7" fill={FILL} />
    <path d="M34 72c10-2 24 0 34 10 4 4 6 10 6 14H30c0-6 2-14 4-24z" fill={FILL} />
    <path d="M36 78h40c0 4-2 8-4 10H40c-2-2-4-6-4-10z" fill={FILL} />
  </svg>
);

const silSupine: SilFn = () => (
  <svg viewBox="0 0 100 120" aria-hidden focusable="false">
    <ellipse cx="50" cy="112" rx="40" ry="3" fill={MAT} />
    <ellipse cx="18" cy="70" rx="7" ry="7" fill={FILL} />
    <path d="M24 70h52c2 0 4 2 4 5s-2 5-4 5H24c-2 0-4-2-4-5s2-5 4-5z" fill={FILL} />
    <path d="M30 80v8h8v-8M62 80v8h8v-8" fill={FILL} />
  </svg>
);

const silKneesChest: SilFn = () => (
  <svg viewBox="0 0 100 120" aria-hidden focusable="false">
    <ellipse cx="50" cy="112" rx="36" ry="3" fill={MAT} />
    <ellipse cx="22" cy="72" rx="7" ry="7" fill={FILL} />
    <path d="M28 72h36c2 0 4 2 4 5v4c0 2-2 4-4 4H28c-2 0-4-2-4-4v-4c0-3 2-5 4-5z" fill={FILL} />
    <path d="M50 60c8 0 14 8 14 16H40c0-8 4-16 10-16z" fill={FILL} />
    <path d="M42 58c4-2 10-2 14 0-2 4-6 6-8 6s-6-2-6-6z" fill={FILL} />
  </svg>
);

const silBoundAngle: SilFn = () => (
  <svg viewBox="0 0 100 120" aria-hidden focusable="false">
    <ellipse cx="50" cy="112" rx="36" ry="3" fill={MAT} />
    <ellipse cx="50" cy="36" rx="7" ry="8" fill={FILL} />
    <path d="M43 44c0 0 3 4 7 4s7-4 7-4v22c0 2-3 4-7 4s-7-2-7-4V44z" fill={FILL} />
    <path d="M43 70c-8 4-16 12-18 20 4 0 8-2 12-6 4-4 6-8 6-14z" fill={FILL} />
    <path d="M57 70c8 4 16 12 18 20-4 0-8-2-12-6-4-4-6-8-6-14z" fill={FILL} />
    <path d="M36 92h28c2 0 2 3 0 3H36c-2 0-2-3 0-3z" fill={FILL} />
  </svg>
);

const silFish: SilFn = () => (
  <svg viewBox="0 0 100 120" aria-hidden focusable="false">
    <ellipse cx="50" cy="112" rx="36" ry="3" fill={MAT} />
    <ellipse cx="28" cy="58" rx="7" ry="7" fill={FILL} />
    <path
      d="M34 62c6-8 16-12 28-10 8 2 16 8 20 16 1 2-1 4-3 3-6-6-12-10-18-12-8-2-16 0-22 6-1 1-4 0-5-3z"
      fill={FILL}
    />
    <path d="M70 78h18c2 0 4 2 4 4s-2 4-4 4H68c-2 0-2-2-2-4s2-4 4-4z" fill={FILL} />
    <path d="M42 78c2 4 2 10 0 14h-6c2-4 2-10 0-14z" fill={FILL} />
  </svg>
);

const silLegsUp: SilFn = () => (
  <svg viewBox="0 0 100 120" aria-hidden focusable="false">
    <rect x="78" y="20" width="6" height="90" rx="2" fill={MAT} />
    <ellipse cx="30" cy="88" rx="7" ry="7" fill={FILL} />
    <path d="M36 88h28c2 0 4-2 4-5v-4c0-2-2-4-4-4H36c-2 0-4 2-4 4v4c0 3 2 5 4 5z" fill={FILL} />
    <path d="M60 78V28c0-2 2-4 4-4h4c2 0 4 2 4 4v50h-12z" fill={FILL} />
  </svg>
);

const silShoulderStand: SilFn = () => (
  <svg viewBox="0 0 100 120" aria-hidden focusable="false">
    <ellipse cx="50" cy="112" rx="28" ry="3" fill={MAT} />
    <ellipse cx="50" cy="96" rx="8" ry="6" fill={FILL} />
    <path d="M42 90c0-8 2-20 4-36 1-6 3-10 4-10s3 4 4 10c2 16 4 28 4 36h-16z" fill={FILL} />
    <path d="M46 48V22c0-2 2-4 4-4s4 2 4 4v26h-8z" fill={FILL} />
    <path d="M38 88c-6-2-12-2-16 0 2 2 8 4 16 4v-4z" fill={FILL} />
    <path d="M62 88c6-2 12-2 16 0-2 2-8 4-16 4v-4z" fill={FILL} />
  </svg>
);

const silCowFace: SilFn = () => (
  <svg viewBox="0 0 100 120" aria-hidden focusable="false">
    <ellipse cx="50" cy="112" rx="28" ry="3" fill={MAT} />
    <ellipse cx="50" cy="18" rx="7" ry="8" fill={FILL} />
    <path d="M43 26c0 0 3 4 7 4s7-4 7-4v28c0 2-3 4-7 4s-7-2-7-4V26z" fill={FILL} />
    <path d="M57 32c4 2 8 8 8 14-2 0-6-2-8-6V32z" fill={FILL} />
    <path d="M43 48c-4 4-6 10-4 14 2-2 4-6 4-10v-4z" fill={FILL} />
    <path d="M36 78h28c2 0 4 2 4 4s-2 4-4 4H36c-2 0-4-2-4-4s2-4 4-4z" fill={FILL} />
    <path d="M42 70c-2 4-2 8 0 12h6c-2-4-2-8 0-12z" fill={FILL} />
  </svg>
);

const silFrog: SilFn = () => (
  <svg viewBox="0 0 100 120" aria-hidden focusable="false">
    <ellipse cx="50" cy="112" rx="32" ry="3" fill={MAT} />
    <ellipse cx="50" cy="48" rx="7" ry="7" fill={FILL} />
    <path d="M43 54c0 0 3 3 7 3s7-3 7-3v16c0 2-3 3-7 3s-7-1-7-3V54z" fill={FILL} />
    <path d="M36 72c-4 6-6 14-4 20h8c-2-6 0-12 4-16z" fill={FILL} />
    <path d="M64 72c4 6 6 14 4 20h-8c2-6 0-12-4-16z" fill={FILL} />
    <path d="M44 56c-2 4-6 6-10 6 2-4 6-6 10-6z" fill={FILL} />
    <path d="M56 56c2 4 6 6 10 6-2-4-6-6-10-6z" fill={FILL} />
  </svg>
);

const silBreath: SilFn = () => (
  <svg viewBox="0 0 100 120" aria-hidden focusable="false">
    <ellipse cx="50" cy="112" rx="28" ry="3" fill={MAT} />
    <ellipse cx="50" cy="22" rx="8" ry="9" fill={FILL} />
    <path d="M42 32c0 0 3 4 8 4s8-4 8-4v32c0 2-3 5-8 5s-8-3-8-5V32z" fill={FILL} />
    <path d="M42 48c-6 2-12 8-12 14 4-2 8-4 12-6V48z" fill={FILL} />
    <path d="M58 48c6 2 12 8 12 14-4-2-8-4-12-6V48z" fill={FILL} />
    <path d="M34 88h32c2 0 4 2 4 4s-2 4-4 4H34c-2 0-4-2-4-4s2-4 4-4z" fill={FILL} />
    <circle cx="68" cy="28" r="5" fill="none" stroke={FILL} strokeWidth="2" opacity="0.5" />
  </svg>
);

const silWalk: SilFn = () => (
  <svg viewBox="0 0 100 120" aria-hidden focusable="false">
    <ellipse cx="50" cy="112" rx="28" ry="3" fill={MAT} />
    <ellipse cx="46" cy="18" rx="7" ry="8" fill={FILL} />
    <path d="M40 26c0 0 2 4 7 4s7-4 7-4v26c0 2-3 4-7 4s-7-2-7-4V26z" fill={FILL} />
    <path d="M40 36c-4 2-10 6-12 10 2 1 6 0 10-2 3-2 4-4 2-8z" fill={FILL} />
    <path d="M54 36c4 4 10 8 14 10-1 2-5 2-10-2-3-2-5-4-4-8z" fill={FILL} />
    <path d="M47 54c-4 8-10 24-12 40 3 0 6-2 7-4l5-28z" fill={FILL} />
    <path d="M50 54c4 8 10 24 14 40-3 0-6-2-8-4l-6-28z" fill={FILL} />
  </svg>
);

const silSquat: SilFn = () => (
  <svg viewBox="0 0 100 120" aria-hidden focusable="false">
    <ellipse cx="50" cy="112" rx="32" ry="3" fill={MAT} />
    <ellipse cx="50" cy="28" rx="7" ry="8" fill={FILL} />
    <path d="M43 36c0 0 3 4 7 4s7-4 7-4v20c0 2-3 4-7 4s-7-2-7-4V36z" fill={FILL} />
    <path d="M57 42h14c2 0 2 3 0 4H57z" fill={FILL} />
    <path d="M43 58c-6 4-12 12-14 28 3 0 6-2 8-4 3-4 6-12 6-24z" fill={FILL} />
    <path d="M57 58c6 4 12 12 14 28-3 0-6-2-8-4-3-4-6-12-6-24z" fill={FILL} />
  </svg>
);

const silRoutine: SilFn = () => (
  <svg viewBox="0 0 100 120" aria-hidden focusable="false">
    <circle cx="50" cy="60" r="36" fill="none" stroke={FILL} strokeWidth="6" opacity="0.35" />
    <circle
      cx="50"
      cy="60"
      r="36"
      fill="none"
      stroke={FILL}
      strokeWidth="6"
      strokeDasharray="40 180"
      strokeLinecap="round"
      transform="rotate(-90 50 60)"
    />
    <ellipse cx="50" cy="48" rx="6" ry="7" fill={FILL} />
    <path d="M44 55c0 0 2 3 6 3s6-3 6-3v16c0 1-2 3-6 3s-6-2-6-3V55z" fill={FILL} />
  </svg>
);

const silSun: SilFn = () => (
  <svg viewBox="0 0 100 120" aria-hidden focusable="false">
    <circle cx="78" cy="22" r="10" fill={FILL} opacity="0.35" />
    <ellipse cx="40" cy="20" rx="7" ry="8" fill={FILL} />
    <path d="M34 28c0 0 2 4 7 4s7-4 7-4v26c0 2-3 4-7 4s-7-2-7-4V28z" fill={FILL} />
    <path d="M34 34c-2-4-6-12-8-18 2-1 5 0 8 6 2 4 2 8 0 12z" fill={FILL} />
    <path d="M48 34c2-4 6-12 8-18-2-1-5 0-8 6-2 4-2 8 0 12z" fill={FILL} />
    <path d="M41 56c-4 8-8 24-8 40h8c0-12 2-24 6-36z" fill={FILL} />
    <path d="M44 56c4 8 8 24 10 40h-8c0-12-2-24-2-40z" fill={FILL} />
  </svg>
);

const BY_SIL: Record<string, SilFn> = {
  tadasana: silMountain,
  vrikshasana: silTree,
  virabhadrasana: silWarrior,
  anjaneyasana: silLunge,
  paschimottanasana: silSeatedFold,
  "ardha-matsyendrasana": silTwist,
  mandukasana: silFrog,
  gomukhasana: silCowFace,
  bhujangasana: silCobra,
  dhanurasana: silBow,
  makarasana: silCobra,
  shavasana: silSupine,
  "yoga-nidra": silSupine,
  "setu-bandhasana": silBridge,
  pawanmuktasana: silKneesChest,
  "supta-baddha-konasana": silBoundAngle,
  matsyasana: silFish,
  "viparita-karani": silLegsUp,
  sarvangasana: silShoulderStand,
  balasana: silChild,
  tratak: silBreath,
  "nadi-shodhana": silBreath,
  "anulom-vilom": silBreath,
  kapalabhati: silBreath,
  bhastrika: silBreath,
  bhramari: silBreath,
  ujjayi: silBreath,
  sitali: silBreath,
  "brahma-mudra": silBreath,
  "surya-namaskar": silSun,
  "brisk-walk": silWalk,
  "vyayama-strength": silSquat,
  abhyanga: silWalk,
  dinacharya: silRoutine
};

const BY_KIND_SIL: Record<string, SilFn> = {
  asana: silMountain,
  pranayama: silBreath,
  exercise: silWalk
};

/** Pose-specific short form cues (mockup style). */
const FORM_CUES: Record<string, FormCue[]> = {
  tadasana: [
    { label: "Crown lifts, gaze soft", lx: 8, ly: 10, bx: 50, by: 12, align: "left" },
    { label: "Arms reach up, palms face in", lx: 62, ly: 8, bx: 58, by: 10, align: "right" },
    { label: "Shoulders soft, chest open", lx: 6, ly: 32, bx: 44, by: 32, align: "left" },
    { label: "Ribs knit, core lightly engaged", lx: 60, ly: 40, bx: 56, by: 42, align: "right" },
    { label: "Feet hip-width, press evenly", lx: 6, ly: 78, bx: 44, by: 92, align: "left" },
    { label: "Knees soft, thighs engage", lx: 60, ly: 72, bx: 54, by: 78, align: "right" }
  ],
  "setu-bandhasana": [
    { label: "Lift chest toward chin", lx: 4, ly: 28, bx: 36, by: 48, align: "left" },
    { label: "Hips lift, lengthen front body", lx: 34, ly: 8, bx: 52, by: 42, align: "center" },
    { label: "Knees over ankles", lx: 68, ly: 22, bx: 72, by: 70, align: "right" },
    { label: "Shoulders root, neck relaxed", lx: 4, ly: 68, bx: 28, by: 78, align: "left" },
    { label: "Arms active, hands clasped", lx: 28, ly: 86, bx: 48, by: 82, align: "center" },
    { label: "Feet hip-width, press evenly", lx: 66, ly: 78, bx: 78, by: 96, align: "right" }
  ],
  bhujangasana: [
    { label: "Crown lifts, gaze soft forward", lx: 58, ly: 12, bx: 72, by: 36, align: "right" },
    { label: "Shoulders away from ears", lx: 4, ly: 28, bx: 58, by: 48, align: "left" },
    { label: "Elbows hug in beside ribs", lx: 4, ly: 48, bx: 52, by: 58, align: "left" },
    { label: "Chest opens, heart forward", lx: 58, ly: 42, bx: 62, by: 52, align: "right" },
    { label: "Navel stays grounded", lx: 4, ly: 72, bx: 40, by: 78, align: "left" },
    { label: "Legs long, tops of feet press", lx: 58, ly: 78, bx: 70, by: 88, align: "right" }
  ],
  paschimottanasana: [
    { label: "Spine long, fold from hips", lx: 4, ly: 22, bx: 42, by: 52, align: "left" },
    { label: "Crown soft toward shins", lx: 58, ly: 18, bx: 40, by: 48, align: "right" },
    { label: "Shoulders relax away from ears", lx: 4, ly: 48, bx: 48, by: 58, align: "left" },
    { label: "Reach toward feet, not force", lx: 58, ly: 48, bx: 70, by: 72, align: "right" },
    { label: "Legs active, toes flex up", lx: 58, ly: 78, bx: 72, by: 88, align: "right" },
    { label: "Sit bones root evenly", lx: 4, ly: 78, bx: 36, by: 82, align: "left" }
  ],
  "ardha-matsyendrasana": [
    { label: "Lengthen spine on the inhale", lx: 4, ly: 12, bx: 48, by: 28, align: "left" },
    { label: "Twist from mid-back, not neck", lx: 58, ly: 18, bx: 62, by: 42, align: "right" },
    { label: "Elbow presses outside the knee", lx: 4, ly: 42, bx: 40, by: 50, align: "left" },
    { label: "Both sit bones stay grounded", lx: 58, ly: 55, bx: 50, by: 78, align: "right" },
    { label: "Gaze soft over the shoulder", lx: 58, ly: 8, bx: 52, by: 20, align: "right" },
    { label: "Breathe into the side ribs", lx: 4, ly: 72, bx: 48, by: 48, align: "left" }
  ],
  vrikshasana: [
    { label: "Gaze soft on one fixed point", lx: 4, ly: 10, bx: 50, by: 16, align: "left" },
    { label: "Palms together at the heart", lx: 58, ly: 22, bx: 50, by: 36, align: "right" },
    { label: "Standing hip steady, tall", lx: 4, ly: 40, bx: 48, by: 50, align: "left" },
    { label: "Foot on inner thigh or calf", lx: 58, ly: 55, bx: 42, by: 70, align: "right" },
    { label: "Never press into the knee joint", lx: 4, ly: 68, bx: 48, by: 72, align: "left" },
    { label: "Standing foot roots evenly", lx: 58, ly: 82, bx: 48, by: 100, align: "right" }
  ],
  virabhadrasana: [
    { label: "Arms reach up, biceps by ears", lx: 58, ly: 8, bx: 50, by: 18, align: "right" },
    { label: "Hips square toward the front", lx: 4, ly: 36, bx: 46, by: 50, align: "left" },
    { label: "Front knee tracks over ankle", lx: 58, ly: 48, bx: 62, by: 78, align: "right" },
    { label: "Back leg strong and long", lx: 4, ly: 62, bx: 36, by: 88, align: "left" },
    { label: "Chest open, shoulders soft", lx: 4, ly: 20, bx: 44, by: 36, align: "left" },
    { label: "Press through both feet", lx: 58, ly: 82, bx: 55, by: 100, align: "right" }
  ],
  anjaneyasana: [
    { label: "Arms lift, chest opens", lx: 58, ly: 10, bx: 50, by: 28, align: "right" },
    { label: "Hips sink forward gently", lx: 4, ly: 40, bx: 48, by: 56, align: "left" },
    { label: "Front knee over the ankle", lx: 58, ly: 48, bx: 64, by: 78, align: "right" },
    { label: "Back knee soft on the mat", lx: 4, ly: 72, bx: 42, by: 96, align: "left" },
    { label: "Tailbone lengthens down", lx: 4, ly: 52, bx: 46, by: 58, align: "left" },
    { label: "Gaze soft, breath steady", lx: 58, ly: 28, bx: 48, by: 20, align: "right" }
  ],
  dhanurasana: [
    { label: "Chest lifts, gaze forward", lx: 4, ly: 22, bx: 32, by: 48, align: "left" },
    { label: "Thighs lift away from the mat", lx: 58, ly: 48, bx: 68, by: 78, align: "right" },
    { label: "Hands hold ankles firmly", lx: 58, ly: 28, bx: 48, by: 58, align: "right" },
    { label: "Balance on the lower belly", lx: 4, ly: 55, bx: 48, by: 68, align: "left" },
    { label: "Shoulders draw back and down", lx: 4, ly: 36, bx: 36, by: 52, align: "left" },
    { label: "Breathe; release slowly", lx: 58, ly: 78, bx: 70, by: 90, align: "right" }
  ],
  balasana: [
    { label: "Forehead soft to the mat", lx: 4, ly: 40, bx: 28, by: 70, align: "left" },
    { label: "Arms rest alongside or forward", lx: 58, ly: 48, bx: 60, by: 82, align: "right" },
    { label: "Hips settle toward the heels", lx: 4, ly: 62, bx: 48, by: 88, align: "left" },
    { label: "Shoulders melt away from ears", lx: 58, ly: 32, bx: 50, by: 72, align: "right" },
    { label: "Belly soft between the thighs", lx: 4, ly: 78, bx: 48, by: 84, align: "left" },
    { label: "Breathe into the back body", lx: 58, ly: 68, bx: 62, by: 78, align: "right" }
  ],
  shavasana: [
    { label: "Head heavy, neck long", lx: 4, ly: 48, bx: 20, by: 70, align: "left" },
    { label: "Arms rest away from the body", lx: 58, ly: 42, bx: 70, by: 70, align: "right" },
    { label: "Palms soft, fingers curl", lx: 58, ly: 58, bx: 72, by: 78, align: "right" },
    { label: "Legs heavy, feet fall open", lx: 4, ly: 72, bx: 50, by: 82, align: "left" },
    { label: "Jaw and brow release", lx: 4, ly: 32, bx: 22, by: 68, align: "left" },
    { label: "Breath soft and natural", lx: 58, ly: 78, bx: 50, by: 75, align: "right" }
  ],
  "yoga-nidra": [
    { label: "Body fully supported", lx: 4, ly: 48, bx: 40, by: 75, align: "left" },
    { label: "Eyes closed, gaze inward", lx: 58, ly: 42, bx: 20, by: 70, align: "right" },
    { label: "Arms and legs soft and heavy", lx: 4, ly: 68, bx: 55, by: 80, align: "left" },
    { label: "Jaw unclenched", lx: 58, ly: 58, bx: 22, by: 70, align: "right" },
    { label: "Follow the guided breath", lx: 4, ly: 32, bx: 48, by: 72, align: "left" },
    { label: "Stay still until invited up", lx: 58, ly: 78, bx: 60, by: 82, align: "right" }
  ],
  sarvangasana: [
    { label: "Legs stack over the hips", lx: 58, ly: 8, bx: 52, by: 28, align: "right" },
    { label: "Chin soft toward the chest", lx: 4, ly: 72, bx: 50, by: 92, align: "left" },
    { label: "Hands support the mid-back", lx: 4, ly: 55, bx: 38, by: 88, align: "left" },
    { label: "Elbows shoulder-width", lx: 58, ly: 68, bx: 62, by: 88, align: "right" },
    { label: "Weight in shoulders, not neck", lx: 4, ly: 82, bx: 50, by: 98, align: "left" },
    { label: "Come down vertebra by vertebra", lx: 58, ly: 40, bx: 52, by: 55, align: "right" }
  ],
  matsyasana: [
    { label: "Crown rests lightly", lx: 4, ly: 28, bx: 28, by: 58, align: "left" },
    { label: "Chest lifts toward the sky", lx: 58, ly: 22, bx: 52, by: 58, align: "right" },
    { label: "Weight in the elbows", lx: 4, ly: 55, bx: 42, by: 78, align: "left" },
    { label: "Throat soft and open", lx: 58, ly: 42, bx: 36, by: 58, align: "right" },
    { label: "Legs long and active", lx: 58, ly: 72, bx: 78, by: 82, align: "right" },
    { label: "Breathe into the upper chest", lx: 4, ly: 78, bx: 48, by: 68, align: "left" }
  ],
  "viparita-karani": [
    { label: "Legs rest up the wall", lx: 58, ly: 18, bx: 70, by: 40, align: "right" },
    { label: "Hips close to the wall", lx: 4, ly: 48, bx: 55, by: 78, align: "left" },
    { label: "Arms soft out to the sides", lx: 4, ly: 68, bx: 36, by: 88, align: "left" },
    { label: "Shoulders and neck release", lx: 58, ly: 72, bx: 32, by: 88, align: "right" },
    { label: "Soft bend in the knees ok", lx: 58, ly: 40, bx: 68, by: 50, align: "right" },
    { label: "Breath settles naturally", lx: 4, ly: 32, bx: 40, by: 80, align: "left" }
  ],
  "supta-baddha-konasana": [
    { label: "Crown long, jaw soft", lx: 4, ly: 12, bx: 50, by: 36, align: "left" },
    { label: "Soles of the feet together", lx: 58, ly: 72, bx: 50, by: 92, align: "right" },
    { label: "Knees fall open gently", lx: 4, ly: 55, bx: 32, by: 82, align: "left" },
    { label: "Support thighs if needed", lx: 58, ly: 55, bx: 68, by: 82, align: "right" },
    { label: "Hands rest on belly or sides", lx: 4, ly: 40, bx: 48, by: 55, align: "left" },
    { label: "Breathe into the hips", lx: 58, ly: 28, bx: 50, by: 60, align: "right" }
  ],
  pawanmuktasana: [
    { label: "Knees draw into the chest", lx: 58, ly: 22, bx: 52, by: 58, align: "right" },
    { label: "Head heavy on the mat", lx: 4, ly: 48, bx: 22, by: 72, align: "left" },
    { label: "Arms wrap the shins", lx: 4, ly: 32, bx: 48, by: 58, align: "left" },
    { label: "Low back presses down", lx: 58, ly: 58, bx: 50, by: 78, align: "right" },
    { label: "Shoulders soft", lx: 4, ly: 68, bx: 30, by: 75, align: "left" },
    { label: "Rock gently if it feels good", lx: 58, ly: 78, bx: 55, by: 70, align: "right" }
  ],
  gomukhasana: [
    { label: "Sit bones even on the mat", lx: 4, ly: 72, bx: 50, by: 82, align: "left" },
    { label: "Knees stack, thighs cross", lx: 58, ly: 62, bx: 48, by: 75, align: "right" },
    { label: "Top elbow reaches up", lx: 58, ly: 12, bx: 58, by: 36, align: "right" },
    { label: "Bottom hand climbs the spine", lx: 4, ly: 48, bx: 44, by: 52, align: "left" },
    { label: "Chest lifts, shoulders soft", lx: 4, ly: 28, bx: 50, by: 40, align: "left" },
    { label: "Switch sides evenly", lx: 58, ly: 78, bx: 55, by: 70, align: "right" }
  ],
  mandukasana: [
    { label: "Sit tall in Vajrasana first", lx: 4, ly: 22, bx: 50, by: 50, align: "left" },
    { label: "Fists press near the navel", lx: 58, ly: 32, bx: 48, by: 56, align: "right" },
    { label: "Fold forward on the exhale", lx: 4, ly: 48, bx: 50, by: 55, align: "left" },
    { label: "Keep gentle abdominal pressure", lx: 58, ly: 52, bx: 50, by: 58, align: "right" },
    { label: "Hips stay on the heels", lx: 4, ly: 72, bx: 42, by: 88, align: "left" },
    { label: "Empty stomach only", lx: 58, ly: 78, bx: 58, by: 70, align: "right" }
  ],
  makarasana: [
    { label: "Forehead or cheek on hands", lx: 58, ly: 18, bx: 70, by: 40, align: "right" },
    { label: "Elbows wide, shoulders soft", lx: 4, ly: 36, bx: 55, by: 55, align: "left" },
    { label: "Belly and chest rest down", lx: 4, ly: 55, bx: 45, by: 72, align: "left" },
    { label: "Legs long and heavy", lx: 58, ly: 72, bx: 70, by: 88, align: "right" },
    { label: "Breath soft into the back", lx: 4, ly: 72, bx: 50, by: 68, align: "left" },
    { label: "Rest between stronger poses", lx: 58, ly: 48, bx: 60, by: 60, align: "right" }
  ],
  "nadi-shodhana": [
    { label: "Sit tall, spine long", lx: 4, ly: 18, bx: 50, by: 40, align: "left" },
    { label: "Right hand in Vishnu mudra", lx: 58, ly: 22, bx: 62, by: 32, align: "right" },
    { label: "Close right nostril, inhale left", lx: 4, ly: 42, bx: 48, by: 28, align: "left" },
    { label: "Close left, exhale right", lx: 58, ly: 48, bx: 52, by: 28, align: "right" },
    { label: "Shoulders soft, jaw easy", lx: 4, ly: 62, bx: 50, by: 48, align: "left" },
    { label: "Even, unforced breath", lx: 58, ly: 72, bx: 55, by: 55, align: "right" }
  ],
  "anulom-vilom": [
    { label: "Spine tall, chest open", lx: 4, ly: 18, bx: 50, by: 40, align: "left" },
    { label: "Alternate nostrils gently", lx: 58, ly: 22, bx: 55, by: 28, align: "right" },
    { label: "No strain in the fingers", lx: 4, ly: 42, bx: 62, by: 35, align: "left" },
    { label: "Equal inhale and exhale", lx: 58, ly: 48, bx: 50, by: 45, align: "right" },
    { label: "Eyes soft or closed", lx: 4, ly: 62, bx: 50, by: 22, align: "left" },
    { label: "Finish on an exhale", lx: 58, ly: 72, bx: 55, by: 60, align: "right" }
  ],
  kapalabhati: [
    { label: "Sit tall, belly free", lx: 4, ly: 18, bx: 50, by: 45, align: "left" },
    { label: "Sharp exhale, passive inhale", lx: 58, ly: 28, bx: 50, by: 40, align: "right" },
    { label: "Pump from the lower belly", lx: 4, ly: 48, bx: 50, by: 55, align: "left" },
    { label: "Shoulders stay quiet", lx: 58, ly: 48, bx: 50, by: 38, align: "right" },
    { label: "Stop if dizzy; rest", lx: 4, ly: 72, bx: 48, by: 70, align: "left" },
    { label: "Empty stomach preferred", lx: 58, ly: 72, bx: 55, by: 80, align: "right" }
  ],
  bhastrika: [
    { label: "Spine long, chest open", lx: 4, ly: 18, bx: 50, by: 40, align: "left" },
    { label: "Forceful inhale and exhale", lx: 58, ly: 28, bx: 50, by: 35, align: "right" },
    { label: "Belly and chest move together", lx: 4, ly: 48, bx: 50, by: 52, align: "left" },
    { label: "Keep the face soft", lx: 58, ly: 12, bx: 50, by: 22, align: "right" },
    { label: "Pause if overheated", lx: 4, ly: 72, bx: 48, by: 70, align: "left" },
    { label: "Learn pace from a teacher", lx: 58, ly: 72, bx: 55, by: 80, align: "right" }
  ],
  bhramari: [
    { label: "Sit comfortably upright", lx: 4, ly: 18, bx: 50, by: 40, align: "left" },
    { label: "Ears gently covered", lx: 58, ly: 18, bx: 55, by: 24, align: "right" },
    { label: "Inhale fully through the nose", lx: 4, ly: 42, bx: 50, by: 28, align: "left" },
    { label: "Exhale with a soft hum", lx: 58, ly: 42, bx: 50, by: 32, align: "right" },
    { label: "Feel vibration in the skull", lx: 4, ly: 62, bx: 50, by: 22, align: "left" },
    { label: "Jaw and brow stay soft", lx: 58, ly: 72, bx: 50, by: 50, align: "right" }
  ],
  ujjayi: [
    { label: "Slight constriction at the throat", lx: 4, ly: 22, bx: 50, by: 28, align: "left" },
    { label: "Ocean sound on inhale/exhale", lx: 58, ly: 22, bx: 52, by: 30, align: "right" },
    { label: "Lips closed, breath through nose", lx: 4, ly: 42, bx: 50, by: 24, align: "left" },
    { label: "Spine tall, chest open", lx: 58, ly: 48, bx: 50, by: 45, align: "right" },
    { label: "Even length of breath", lx: 4, ly: 62, bx: 50, by: 50, align: "left" },
    { label: "Never force the sound", lx: 58, ly: 72, bx: 55, by: 60, align: "right" }
  ],
  sitali: [
    { label: "Curl the tongue (or purse lips)", lx: 4, ly: 18, bx: 50, by: 24, align: "left" },
    { label: "Inhale cool air through the roll", lx: 58, ly: 22, bx: 52, by: 26, align: "right" },
    { label: "Exhale gently through the nose", lx: 4, ly: 42, bx: 50, by: 28, align: "left" },
    { label: "Sit tall, shoulders soft", lx: 58, ly: 48, bx: 50, by: 45, align: "right" },
    { label: "Use when feeling heated", lx: 4, ly: 62, bx: 48, by: 55, align: "left" },
    { label: "Close mouth if tongue won't curl", lx: 58, ly: 72, bx: 55, by: 30, align: "right" }
  ],
  tratak: [
    { label: "Gaze softly at one point", lx: 4, ly: 18, bx: 50, by: 24, align: "left" },
    { label: "Eyes steady, blink only as needed", lx: 58, ly: 22, bx: 52, by: 26, align: "right" },
    { label: "Spine tall, jaw unclenched", lx: 4, ly: 42, bx: 50, by: 40, align: "left" },
    { label: "Shoulders rest down", lx: 58, ly: 48, bx: 50, by: 45, align: "right" },
    { label: "Then close eyes and see the afterimage", lx: 4, ly: 62, bx: 48, by: 28, align: "left" },
    { label: "Stop if eyes feel strained", lx: 58, ly: 72, bx: 55, by: 55, align: "right" }
  ],
  "brahma-mudra": [
    { label: "Sit tall, chin parallel to floor", lx: 4, ly: 18, bx: 50, by: 24, align: "left" },
    { label: "Turn head slowly right, then left", lx: 58, ly: 22, bx: 55, by: 26, align: "right" },
    { label: "Move with the breath", lx: 4, ly: 42, bx: 50, by: 40, align: "left" },
    { label: "Shoulders stay quiet", lx: 58, ly: 48, bx: 50, by: 45, align: "right" },
    { label: "No forcing the range", lx: 4, ly: 62, bx: 48, by: 30, align: "left" },
    { label: "Return to center and rest", lx: 58, ly: 72, bx: 50, by: 55, align: "right" }
  ],
  "surya-namaskar": [
    { label: "Begin in Mountain, breath linked", lx: 4, ly: 12, bx: 42, by: 28, align: "left" },
    { label: "Fold, plank, and open the chest", lx: 58, ly: 28, bx: 45, by: 50, align: "right" },
    { label: "Move steadily, not rushed", lx: 4, ly: 48, bx: 42, by: 55, align: "left" },
    { label: "Knees down if wrists tire", lx: 58, ly: 55, bx: 48, by: 85, align: "right" },
    { label: "Keep the neck soft throughout", lx: 4, ly: 68, bx: 42, by: 22, align: "left" },
    { label: "Finish standing, breath calm", lx: 58, ly: 78, bx: 45, by: 95, align: "right" }
  ],
  "brisk-walk": [
    { label: "Stand tall, gaze forward", lx: 4, ly: 12, bx: 46, by: 20, align: "left" },
    { label: "Arms swing naturally", lx: 58, ly: 28, bx: 58, by: 40, align: "right" },
    { label: "Land softly heel to toe", lx: 4, ly: 72, bx: 42, by: 95, align: "left" },
    { label: "Stride even, not forced", lx: 58, ly: 55, bx: 55, by: 80, align: "right" },
    { label: "Breathe through the nose when able", lx: 4, ly: 42, bx: 48, by: 35, align: "left" },
    { label: "Keep shoulders relaxed", lx: 58, ly: 12, bx: 48, by: 32, align: "right" }
  ],
  "vyayama-strength": [
    { label: "Feet hip-width, toes forward", lx: 4, ly: 78, bx: 42, by: 100, align: "left" },
    { label: "Sit hips back as if to a chair", lx: 58, ly: 48, bx: 55, by: 65, align: "right" },
    { label: "Knees track over the toes", lx: 4, ly: 55, bx: 40, by: 85, align: "left" },
    { label: "Chest lifts, spine long", lx: 58, ly: 22, bx: 52, by: 40, align: "right" },
    { label: "Weight in the heels", lx: 58, ly: 78, bx: 60, by: 100, align: "right" },
    { label: "Arms help balance as needed", lx: 4, ly: 28, bx: 62, by: 42, align: "left" }
  ],
  abhyanga: [
    { label: "Warm oil on the palms", lx: 4, ly: 22, bx: 48, by: 40, align: "left" },
    { label: "Long strokes on the limbs", lx: 58, ly: 35, bx: 55, by: 70, align: "right" },
    { label: "Circles on joints", lx: 4, ly: 48, bx: 45, by: 55, align: "left" },
    { label: "Gentle on the abdomen", lx: 58, ly: 52, bx: 48, by: 50, align: "right" },
    { label: "Rest 10 to 15 minutes after", lx: 4, ly: 72, bx: 48, by: 80, align: "left" },
    { label: "Bath or shower with warm water", lx: 58, ly: 78, bx: 55, by: 90, align: "right" }
  ],
  dinacharya: [
    { label: "Rise with a steady morning rhythm", lx: 4, ly: 18, bx: 50, by: 45, align: "left" },
    { label: "Tongue scrape, rinse, hydrate", lx: 58, ly: 28, bx: 55, by: 50, align: "right" },
    { label: "Move the body before screens", lx: 4, ly: 48, bx: 50, by: 60, align: "left" },
    { label: "Eat at regular times", lx: 58, ly: 55, bx: 55, by: 65, align: "right" },
    { label: "Wind down before late night", lx: 4, ly: 72, bx: 48, by: 75, align: "left" },
    { label: "Sleep on a consistent schedule", lx: 58, ly: 78, bx: 55, by: 85, align: "right" }
  ]
};

const FALLBACK_CUES: FormCue[] = [
  { label: "Spine long, crown lifts", lx: 4, ly: 14, bx: 50, by: 20, align: "left" },
  { label: "Shoulders soft, chest open", lx: 58, ly: 22, bx: 55, by: 35, align: "right" },
  { label: "Core lightly engaged", lx: 4, ly: 45, bx: 48, by: 50, align: "left" },
  { label: "Breath even through the nose", lx: 58, ly: 48, bx: 52, by: 45, align: "right" },
  { label: "Press evenly through the base", lx: 4, ly: 75, bx: 45, by: 95, align: "left" },
  { label: "Hold with ease, never force", lx: 58, ly: 78, bx: 55, by: 85, align: "right" }
];

export function getFormCues(practiceId: string): FormCue[] {
  return FORM_CUES[practiceId] ?? FALLBACK_CUES;
}

export function FormSilhouette({
  practiceId,
  kind,
  className,
  style
}: {
  practiceId: string;
  kind: string;
  className?: string;
  style?: CSSProperties;
}) {
  const Sil = BY_SIL[practiceId] ?? BY_KIND_SIL[kind] ?? silMountain;
  return (
    <span
      className={`hj-form-sil${className ? ` ${className}` : ""}`}
      style={style}
      role="img"
      aria-label={`${practiceId} form silhouette`}
    >
      <Sil />
    </span>
  );
}

/** Annotated Form panel for the Yoga Library Card. */
export function FormGuide({ practiceId, kind }: { practiceId: string; kind: string }) {
  const cues = getFormCues(practiceId);
  return (
    <div className="hj-form-guide" aria-label="Form alignment cues">
      <div className="hj-form-sil-stage">
        <FormSilhouette practiceId={practiceId} kind={kind} />
      </div>
      <svg className="hj-form-leaders" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        {cues.map((c) => {
          const startX =
            c.align === "right" ? c.lx : c.align === "center" ? c.lx : Math.min(c.lx + 20, 42);
          const startY = c.ly + 1.5;
          return (
            <g key={`${c.label}-${c.lx}-${c.ly}`}>
              <line
                x1={startX}
                y1={startY}
                x2={c.bx}
                y2={c.by}
                stroke={FILL}
                strokeWidth="0.5"
                strokeDasharray="1.3 1.15"
                strokeLinecap="round"
                opacity="0.8"
              />
              <circle cx={c.bx} cy={c.by} r="1" fill={FILL} />
            </g>
          );
        })}
      </svg>
      {cues.map((c) => (
        <p
          key={`${c.label}-${c.lx}-${c.ly}`}
          className={`hj-form-cue align-${c.align ?? "left"}`}
          style={{ left: `${c.lx}%`, top: `${c.ly}%` }}
        >
          {c.label}
        </p>
      ))}
    </div>
  );
}
