/**
 * Generate Yoga Library Card Form diagram images (SVG) for every practice.
 * Output: frontend/public/yoga/form/{id}.svg
 * Also patches formFile into frontend/public/yoga/manifest.json
 *
 * Run: node scripts/generate-yoga-form-images.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(ROOT, "frontend/public/yoga/form");
const MANIFEST = path.join(ROOT, "frontend/public/yoga/manifest.json");

const FILL = "#5b7052";
const MAT = "rgba(91,112,82,0.18)";
const BG = "#eef3ea";
const INK = "#2c342c";
const W = 640;
const H = 520;

/** Silhouette bodies — viewBox 0 0 100 120, placed in center of card. */
const SILS = {
  mountain: `
    <ellipse cx="50" cy="114" rx="26" ry="2.5" fill="${MAT}"/>
    <ellipse cx="50" cy="16" rx="6.5" ry="7.5" fill="${FILL}"/>
    <rect x="46.5" y="22" width="7" height="6" rx="2" fill="${FILL}"/>
    <path d="M41 28c0 0 3 3 9 3s9-3 9-3v30c0 2.5-3.5 5-9 5s-9-2.5-9-5V28z" fill="${FILL}"/>
    <path d="M42 30v-2c0-1-0.5-2-1.5-2.2L37 8.5c-0.4-1.2 0.6-2.3 1.8-2.1L42 7.2c1.2 0.2 2 1.2 2 2.4V32h-2z" fill="${FILL}"/>
    <path d="M58 30v-2c0-1 0.5-2 1.5-2.2L63 8.5c0.4-1.2-0.6-2.3-1.8-2.1L58 7.2c-1.2 0.2-2 1.2-2 2.4V32h2z" fill="${FILL}"/>
    <ellipse cx="39.2" cy="6.2" rx="3" ry="3.6" fill="${FILL}"/>
    <ellipse cx="60.8" cy="6.2" rx="3" ry="3.6" fill="${FILL}"/>
    <path d="M41 60c0 0 3 3.5 9 3.5s9-3.5 9-3.5l3.5 48c0 2-2 3.5-4 3.5h-3.5c-1.6 0-2.6-1-3-2.6L50 78l-1.5 31.4c-0.4 1.6-1.4 2.6-3 2.6H42c-2 0-4-1.5-4-3.5L41 60z" fill="${FILL}"/>`,
  bridge: `
    <ellipse cx="50" cy="112" rx="36" ry="3" fill="${MAT}"/>
    <ellipse cx="22" cy="78" rx="7" ry="6" fill="${FILL}"/>
    <path d="M28 78c8-2 18-22 32-28 10-4 18-2 22 6 2 4 2 10-2 14-6 6-16 8-28 6-14-2-22 4-24 10l-4-2c2-8 8-12 18-14 10-2 20-4 24-8 2-2 2-5 0-7-4-4-10-5-18-2-12 5-22 22-28 26z" fill="${FILL}"/>
    <path d="M62 56c6 2 14 18 16 32 1 4-1 6-4 6h-3c-2 0-3-1-4-3L62 70z" fill="${FILL}"/>
    <path d="M74 92c2 0 8 2 10 6 1 2 0 4-2 4h-8c-2 0-3-2-2-4 1-2 2-4 2-6z" fill="${FILL}"/>
    <path d="M36 82c8 2 18 2 26-2 2-1 2 2 0 3-8 4-18 5-28 2z" fill="${FILL}"/>`,
  cobra: `
    <ellipse cx="50" cy="112" rx="36" ry="3" fill="${MAT}"/>
    <ellipse cx="72" cy="42" rx="7" ry="7" fill="${FILL}"/>
    <path d="M68 48c-4 8-14 18-28 28-8 6-18 10-28 12v-8c8-2 16-6 22-12 10-10 18-20 22-28 1 0 8 2 12 8z" fill="${FILL}"/>
    <path d="M40 78c12 2 28 2 40-2v8c-12 4-28 5-42 2z" fill="${FILL}"/>
    <path d="M58 58c-2 4-6 6-10 6 0-2 2-6 4-8 2 0 4 0 6 2z" fill="${FILL}"/>`,
  seatedFold: `
    <ellipse cx="50" cy="112" rx="36" ry="3" fill="${MAT}"/>
    <ellipse cx="38" cy="48" rx="7" ry="7" fill="${FILL}"/>
    <path d="M34 54c4 6 10 10 18 12 2 0 4 8 4 14H28c0-8 2-16 6-26z" fill="${FILL}"/>
    <path d="M42 78h40c2 0 4 2 4 4s-2 4-4 4H38c-2 0-2-2-2-4 0-2 2-4 6-4z" fill="${FILL}"/>
    <path d="M44 56c10 4 22 10 30 20 2 2 0 6-2 4-8-8-18-14-28-18z" fill="${FILL}"/>`,
  twist: `
    <ellipse cx="50" cy="112" rx="28" ry="3" fill="${MAT}"/>
    <ellipse cx="48" cy="22" rx="7" ry="8" fill="${FILL}"/>
    <path d="M42 30c0 0 3 4 8 4s8-4 8-4v26c0 2-3 4-8 4s-8-2-8-4V30z" fill="${FILL}"/>
    <path d="M50 40c10 2 18 6 22 10-2 2-6 2-10 0-4-2-8-4-12-6z" fill="${FILL}"/>
    <path d="M50 48c-8 2-14 6-16 10 2 1 6 0 10-2 4-2 6-4 6-8z" fill="${FILL}"/>
    <path d="M34 78h32c2 0 4 2 4 4s-2 4-4 4H34c-2 0-4-2-4-4s2-4 4-4z" fill="${FILL}"/>
    <path d="M58 60v20h-6V62z" fill="${FILL}"/>`,
  tree: `
    <ellipse cx="50" cy="112" rx="22" ry="3" fill="${MAT}"/>
    <ellipse cx="50" cy="16" rx="7" ry="8" fill="${FILL}"/>
    <path d="M43 24c0 0 3 4 7 4s7-4 7-4v30c0 2-3 4-7 4s-7-2-7-4V24z" fill="${FILL}"/>
    <path d="M43 32c-4-2-10-4-12-12 2-1 6 0 10 4 3 3 4 6 2 8z" fill="${FILL}"/>
    <path d="M57 32c4-2 10-4 12-12-2-1-6 0-10 4-3 3-4 6-2 8z" fill="${FILL}"/>
    <path d="M50 58v46c0 2-2 4-5 4h-2c-2 0-4-2-4-4V62z" fill="${FILL}"/>
    <path d="M50 62c-8 4-14 10-14 14 0 2 2 3 4 2 4-2 8-6 10-12z" fill="${FILL}"/>`,
  warrior: `
    <ellipse cx="50" cy="112" rx="36" ry="3" fill="${MAT}"/>
    <ellipse cx="42" cy="18" rx="7" ry="8" fill="${FILL}"/>
    <path d="M36 26c0 0 2 4 7 4s7-4 7-4v28c0 2-3 4-7 4s-7-2-7-4V26z" fill="${FILL}"/>
    <path d="M36 32c-2-4-6-12-8-18 2-1 5 0 8 6 2 4 2 8 0 12z" fill="${FILL}"/>
    <path d="M50 32c2-4 6-12 8-18-2-1-5 0-8 6-2 4-2 8 0 12z" fill="${FILL}"/>
    <path d="M43 56c6 2 16 12 20 28 1 4-1 8-4 8h-3c-2 0-3-2-4-4L46 70z" fill="${FILL}"/>
    <path d="M40 58c-6 6-12 16-14 30-1 4 1 6 4 6h3c2 0 3-2 3-4l4-28z" fill="${FILL}"/>`,
  lunge: `
    <ellipse cx="50" cy="112" rx="36" ry="3" fill="${MAT}"/>
    <ellipse cx="44" cy="20" rx="7" ry="8" fill="${FILL}"/>
    <path d="M38 28c0 0 2 4 7 4s7-4 7-4v24c0 2-3 4-7 4s-7-2-7-4V28z" fill="${FILL}"/>
    <path d="M38 34c-2-4-5-12-7-18 2-1 5 1 8 7 2 4 2 8-1 11z" fill="${FILL}"/>
    <path d="M52 34c2-4 5-12 7-18-2-1-5 1-8 7-2 4-2 8 1 11z" fill="${FILL}"/>
    <path d="M45 54c8 4 18 16 22 30 1 4-1 8-5 8h-3c-2 0-3-2-4-4L48 68z" fill="${FILL}"/>
    <path d="M42 56c-4 8-8 20-8 36h8c0-12 2-22 6-30z" fill="${FILL}"/>`,
  bow: `
    <ellipse cx="50" cy="112" rx="32" ry="3" fill="${MAT}"/>
    <ellipse cx="28" cy="48" rx="7" ry="7" fill="${FILL}"/>
    <path d="M34 52c8-2 20 2 30 12 6 6 10 14 10 22-2 0-6-2-8-6-4-8-10-16-18-20-6-3-12-4-18-4 0-2 2-4 4-4z" fill="${FILL}"/>
    <path d="M68 78c2 6 0 14-4 18-2 0-4-4-4-8 2-4 4-8 8-10z" fill="${FILL}"/>
    <path d="M40 58c8 8 16 18 18 28-4 0-10-6-14-14-2-4-4-8-4-14z" fill="${FILL}"/>`,
  child: `
    <ellipse cx="50" cy="112" rx="32" ry="3" fill="${MAT}"/>
    <ellipse cx="28" cy="70" rx="7" ry="7" fill="${FILL}"/>
    <path d="M34 72c10-2 24 0 34 10 4 4 6 10 6 14H30c0-6 2-14 4-24z" fill="${FILL}"/>
    <path d="M36 78h40c0 4-2 8-4 10H40c-2-2-4-6-4-10z" fill="${FILL}"/>`,
  supine: `
    <ellipse cx="50" cy="112" rx="40" ry="3" fill="${MAT}"/>
    <ellipse cx="18" cy="70" rx="7" ry="7" fill="${FILL}"/>
    <path d="M24 70h52c2 0 4 2 4 5s-2 5-4 5H24c-2 0-4-2-4-5s2-5 4-5z" fill="${FILL}"/>
    <path d="M30 80v8h8v-8M62 80v8h8v-8" fill="${FILL}"/>`,
  kneesChest: `
    <ellipse cx="50" cy="112" rx="36" ry="3" fill="${MAT}"/>
    <ellipse cx="22" cy="72" rx="7" ry="7" fill="${FILL}"/>
    <path d="M28 72h36c2 0 4 2 4 5v4c0 2-2 4-4 4H28c-2 0-4-2-4-4v-4c0-3 2-5 4-5z" fill="${FILL}"/>
    <path d="M50 60c8 0 14 8 14 16H40c0-8 4-16 10-16z" fill="${FILL}"/>
    <path d="M42 58c4-2 10-2 14 0-2 4-6 6-8 6s-6-2-6-6z" fill="${FILL}"/>`,
  boundAngle: `
    <ellipse cx="50" cy="112" rx="36" ry="3" fill="${MAT}"/>
    <ellipse cx="50" cy="36" rx="7" ry="8" fill="${FILL}"/>
    <path d="M43 44c0 0 3 4 7 4s7-4 7-4v22c0 2-3 4-7 4s-7-2-7-4V44z" fill="${FILL}"/>
    <path d="M43 70c-8 4-16 12-18 20 4 0 8-2 12-6 4-4 6-8 6-14z" fill="${FILL}"/>
    <path d="M57 70c8 4 16 12 18 20-4 0-8-2-12-6-4-4-6-8-6-14z" fill="${FILL}"/>
    <path d="M36 92h28c2 0 2 3 0 3H36c-2 0-2-3 0-3z" fill="${FILL}"/>`,
  fish: `
    <ellipse cx="50" cy="112" rx="36" ry="3" fill="${MAT}"/>
    <ellipse cx="28" cy="58" rx="7" ry="7" fill="${FILL}"/>
    <path d="M34 62c6-8 16-12 28-10 8 2 16 8 20 16 1 2-1 4-3 3-6-6-12-10-18-12-8-2-16 0-22 6-1 1-4 0-5-3z" fill="${FILL}"/>
    <path d="M70 78h18c2 0 4 2 4 4s-2 4-4 4H68c-2 0-2-2-2-4s2-4 4-4z" fill="${FILL}"/>
    <path d="M42 78c2 4 2 10 0 14h-6c2-4 2-10 0-14z" fill="${FILL}"/>`,
  legsUp: `
    <rect x="78" y="20" width="6" height="90" rx="2" fill="${MAT}"/>
    <ellipse cx="30" cy="88" rx="7" ry="7" fill="${FILL}"/>
    <path d="M36 88h28c2 0 4-2 4-5v-4c0-2-2-4-4-4H36c-2 0-4 2-4 4v4c0 3 2 5 4 5z" fill="${FILL}"/>
    <path d="M60 78V28c0-2 2-4 4-4h4c2 0 4 2 4 4v50h-12z" fill="${FILL}"/>`,
  shoulderStand: `
    <ellipse cx="50" cy="112" rx="28" ry="3" fill="${MAT}"/>
    <ellipse cx="50" cy="96" rx="8" ry="6" fill="${FILL}"/>
    <path d="M42 90c0-8 2-20 4-36 1-6 3-10 4-10s3 4 4 10c2 16 4 28 4 36h-16z" fill="${FILL}"/>
    <path d="M46 48V22c0-2 2-4 4-4s4 2 4 4v26h-8z" fill="${FILL}"/>
    <path d="M38 88c-6-2-12-2-16 0 2 2 8 4 16 4v-4z" fill="${FILL}"/>
    <path d="M62 88c6-2 12-2 16 0-2 2-8 4-16 4v-4z" fill="${FILL}"/>`,
  cowFace: `
    <ellipse cx="50" cy="112" rx="28" ry="3" fill="${MAT}"/>
    <ellipse cx="50" cy="18" rx="7" ry="8" fill="${FILL}"/>
    <path d="M43 26c0 0 3 4 7 4s7-4 7-4v28c0 2-3 4-7 4s-7-2-7-4V26z" fill="${FILL}"/>
    <path d="M57 32c4 2 8 8 8 14-2 0-6-2-8-6V32z" fill="${FILL}"/>
    <path d="M43 48c-4 4-6 10-4 14 2-2 4-6 4-10v-4z" fill="${FILL}"/>
    <path d="M36 78h28c2 0 4 2 4 4s-2 4-4 4H36c-2 0-4-2-4-4s2-4 4-4z" fill="${FILL}"/>
    <path d="M42 70c-2 4-2 8 0 12h6c-2-4-2-8 0-12z" fill="${FILL}"/>`,
  frog: `
    <ellipse cx="50" cy="112" rx="32" ry="3" fill="${MAT}"/>
    <ellipse cx="50" cy="48" rx="7" ry="7" fill="${FILL}"/>
    <path d="M43 54c0 0 3 3 7 3s7-3 7-3v16c0 2-3 3-7 3s-7-1-7-3V54z" fill="${FILL}"/>
    <path d="M36 72c-4 6-6 14-4 20h8c-2-6 0-12 4-16z" fill="${FILL}"/>
    <path d="M64 72c4 6 6 14 4 20h-8c2-6 0-12-4-16z" fill="${FILL}"/>
    <path d="M44 56c-2 4-6 6-10 6 2-4 6-6 10-6z" fill="${FILL}"/>
    <path d="M56 56c2 4 6 6 10 6-2-4-6-6-10-6z" fill="${FILL}"/>`,
  breath: `
    <ellipse cx="50" cy="112" rx="28" ry="3" fill="${MAT}"/>
    <ellipse cx="50" cy="22" rx="8" ry="9" fill="${FILL}"/>
    <path d="M42 32c0 0 3 4 8 4s8-4 8-4v32c0 2-3 5-8 5s-8-3-8-5V32z" fill="${FILL}"/>
    <path d="M42 48c-6 2-12 8-12 14 4-2 8-4 12-6V48z" fill="${FILL}"/>
    <path d="M58 48c6 2 12 8 12 14-4-2-8-4-12-6V48z" fill="${FILL}"/>
    <path d="M34 88h32c2 0 4 2 4 4s-2 4-4 4H34c-2 0-4-2-4-4s2-4 4-4z" fill="${FILL}"/>
    <circle cx="68" cy="28" r="5" fill="none" stroke="${FILL}" stroke-width="2" opacity="0.5"/>`,
  walk: `
    <ellipse cx="50" cy="112" rx="28" ry="3" fill="${MAT}"/>
    <ellipse cx="46" cy="18" rx="7" ry="8" fill="${FILL}"/>
    <path d="M40 26c0 0 2 4 7 4s7-4 7-4v26c0 2-3 4-7 4s-7-2-7-4V26z" fill="${FILL}"/>
    <path d="M40 36c-4 2-10 6-12 10 2 1 6 0 10-2 3-2 4-4 2-8z" fill="${FILL}"/>
    <path d="M54 36c4 4 10 8 14 10-1 2-5 2-10-2-3-2-5-4-4-8z" fill="${FILL}"/>
    <path d="M47 54c-4 8-10 24-12 40 3 0 6-2 7-4l5-28z" fill="${FILL}"/>
    <path d="M50 54c4 8 10 24 14 40-3 0-6-2-8-4l-6-28z" fill="${FILL}"/>`,
  squat: `
    <ellipse cx="50" cy="112" rx="32" ry="3" fill="${MAT}"/>
    <ellipse cx="50" cy="28" rx="7" ry="8" fill="${FILL}"/>
    <path d="M43 36c0 0 3 4 7 4s7-4 7-4v20c0 2-3 4-7 4s-7-2-7-4V36z" fill="${FILL}"/>
    <path d="M57 42h14c2 0 2 3 0 4H57z" fill="${FILL}"/>
    <path d="M43 58c-6 4-12 12-14 28 3 0 6-2 8-4 3-4 6-12 6-24z" fill="${FILL}"/>
    <path d="M57 58c6 4 12 12 14 28-3 0-6-2-8-4-3-4-6-12-6-24z" fill="${FILL}"/>`,
  routine: `
    <circle cx="50" cy="60" r="36" fill="none" stroke="${FILL}" stroke-width="6" opacity="0.35"/>
    <circle cx="50" cy="60" r="36" fill="none" stroke="${FILL}" stroke-width="6" stroke-dasharray="40 180" stroke-linecap="round" transform="rotate(-90 50 60)"/>
    <ellipse cx="50" cy="48" rx="6" ry="7" fill="${FILL}"/>
    <path d="M44 55c0 0 2 3 6 3s6-3 6-3v16c0 1-2 3-6 3s-6-2-6-3V55z" fill="${FILL}"/>`,
  sun: `
    <circle cx="78" cy="22" r="10" fill="${FILL}" opacity="0.35"/>
    <ellipse cx="40" cy="20" rx="7" ry="8" fill="${FILL}"/>
    <path d="M34 28c0 0 2 4 7 4s7-4 7-4v26c0 2-3 4-7 4s-7-2-7-4V28z" fill="${FILL}"/>
    <path d="M34 34c-2-4-6-12-8-18 2-1 5 0 8 6 2 4 2 8 0 12z" fill="${FILL}"/>
    <path d="M48 34c2-4 6-12 8-18-2-1-5 0-8 6-2 4-2 8 0 12z" fill="${FILL}"/>
    <path d="M41 56c-4 8-8 24-8 40h8c0-12 2-24 6-36z" fill="${FILL}"/>
    <path d="M44 56c4 8 8 24 10 40h-8c0-12-2-24-2-40z" fill="${FILL}"/>`
};

const BY_ID_SIL = {
  tadasana: "mountain",
  vrikshasana: "tree",
  virabhadrasana: "warrior",
  anjaneyasana: "lunge",
  paschimottanasana: "seatedFold",
  "ardha-matsyendrasana": "twist",
  mandukasana: "frog",
  gomukhasana: "cowFace",
  bhujangasana: "cobra",
  dhanurasana: "bow",
  makarasana: "cobra",
  shavasana: "supine",
  "yoga-nidra": "supine",
  "setu-bandhasana": "bridge",
  pawanmuktasana: "kneesChest",
  "supta-baddha-konasana": "boundAngle",
  matsyasana: "fish",
  "viparita-karani": "legsUp",
  sarvangasana: "shoulderStand",
  balasana: "child",
  tratak: "breath",
  "nadi-shodhana": "breath",
  "anulom-vilom": "breath",
  kapalabhati: "breath",
  bhastrika: "breath",
  bhramari: "breath",
  ujjayi: "breath",
  sitali: "breath",
  "brahma-mudra": "breath",
  "surya-namaskar": "sun",
  "brisk-walk": "walk",
  "vyayama-strength": "squat",
  abhyanga: "walk",
  dinacharya: "routine"
};

/** Short form cues — lx/ly/bx/by are % of the diagram canvas. */
const CUES = {
  tadasana: [
    ["Crown lifts, gaze soft", 22, 12, 50, 14, "end"],
    ["Arms reach up, palms face in", 78, 10, 60, 12, "start"],
    ["Shoulders soft, chest open", 22, 34, 44, 34, "end"],
    ["Ribs knit, core lightly engaged", 78, 42, 56, 44, "start"],
    ["Feet hip-width, press evenly", 22, 82, 44, 94, "end"],
    ["Knees soft, thighs engage", 78, 76, 54, 80, "start"]
  ],
  "setu-bandhasana": [
    ["Lift chest toward chin", 22, 30, 36, 50, "end"],
    ["Hips lift, lengthen front body", 50, 8, 52, 44, "middle"],
    ["Knees over ankles", 78, 24, 74, 72, "start"],
    ["Shoulders root, neck relaxed", 22, 72, 28, 80, "end"],
    ["Arms active, hands clasped", 50, 92, 48, 84, "middle"],
    ["Feet hip-width, press evenly", 78, 82, 80, 96, "start"]
  ],
  bhujangasana: [
    ["Crown lifts, gaze soft forward", 78, 14, 74, 38, "start"],
    ["Shoulders away from ears", 22, 30, 58, 50, "end"],
    ["Elbows hug in beside ribs", 22, 50, 52, 60, "end"],
    ["Chest opens, heart forward", 78, 44, 64, 54, "start"],
    ["Navel stays grounded", 22, 76, 40, 80, "end"],
    ["Legs long, tops of feet press", 78, 82, 72, 90, "start"]
  ],
  paschimottanasana: [
    ["Spine long, fold from hips", 22, 24, 42, 54, "end"],
    ["Crown soft toward shins", 78, 20, 40, 50, "start"],
    ["Shoulders relax away from ears", 22, 50, 48, 60, "end"],
    ["Reach toward feet, not force", 78, 50, 72, 74, "start"],
    ["Legs active, toes flex up", 78, 82, 74, 90, "start"],
    ["Sit bones root evenly", 22, 82, 36, 84, "end"]
  ],
  "ardha-matsyendrasana": [
    ["Lengthen spine on the inhale", 22, 14, 48, 30, "end"],
    ["Twist from mid-back, not neck", 78, 20, 64, 44, "start"],
    ["Elbow presses outside the knee", 22, 44, 40, 52, "end"],
    ["Both sit bones stay grounded", 78, 58, 50, 80, "start"],
    ["Gaze soft over the shoulder", 78, 10, 52, 22, "start"],
    ["Breathe into the side ribs", 22, 76, 48, 50, "end"]
  ],
  vrikshasana: [
    ["Gaze soft on one fixed point", 22, 12, 50, 18, "end"],
    ["Palms together at the heart", 78, 24, 50, 38, "start"],
    ["Standing hip steady, tall", 22, 42, 48, 52, "end"],
    ["Foot on inner thigh or calf", 78, 58, 42, 72, "start"],
    ["Never press into the knee joint", 22, 72, 48, 74, "end"],
    ["Standing foot roots evenly", 78, 86, 48, 98, "start"]
  ],
  virabhadrasana: [
    ["Arms reach up, biceps by ears", 78, 10, 50, 20, "start"],
    ["Hips square toward the front", 22, 38, 46, 52, "end"],
    ["Front knee tracks over ankle", 78, 50, 64, 80, "start"],
    ["Back leg strong and long", 22, 66, 36, 90, "end"],
    ["Chest open, shoulders soft", 22, 22, 44, 38, "end"],
    ["Press through both feet", 78, 86, 55, 98, "start"]
  ],
  anjaneyasana: [
    ["Arms lift, chest opens", 78, 12, 50, 30, "start"],
    ["Hips sink forward gently", 22, 42, 48, 58, "end"],
    ["Front knee over the ankle", 78, 50, 66, 80, "start"],
    ["Back knee soft on the mat", 22, 76, 42, 96, "end"],
    ["Tailbone lengthens down", 22, 56, 46, 60, "end"],
    ["Gaze soft, breath steady", 78, 30, 48, 22, "start"]
  ],
  dhanurasana: [
    ["Chest lifts, gaze forward", 22, 24, 32, 50, "end"],
    ["Thighs lift away from the mat", 78, 50, 70, 80, "start"],
    ["Hands hold ankles firmly", 78, 30, 48, 60, "start"],
    ["Balance on the lower belly", 22, 58, 48, 70, "end"],
    ["Shoulders draw back and down", 22, 38, 36, 54, "end"],
    ["Breathe; release slowly", 78, 82, 72, 92, "start"]
  ],
  balasana: [
    ["Forehead soft to the mat", 22, 42, 28, 72, "end"],
    ["Arms rest alongside or forward", 78, 50, 62, 84, "start"],
    ["Hips settle toward the heels", 22, 66, 48, 90, "end"],
    ["Shoulders melt away from ears", 78, 34, 50, 74, "start"],
    ["Belly soft between the thighs", 22, 82, 48, 86, "end"],
    ["Breathe into the back body", 78, 72, 64, 80, "start"]
  ],
  shavasana: [
    ["Head heavy, neck long", 22, 50, 20, 72, "end"],
    ["Arms rest away from the body", 78, 44, 72, 72, "start"],
    ["Palms soft, fingers curl", 78, 60, 74, 80, "start"],
    ["Legs heavy, feet fall open", 22, 76, 50, 84, "end"],
    ["Jaw and brow release", 22, 34, 22, 70, "end"],
    ["Breath soft and natural", 78, 82, 50, 76, "start"]
  ],
  "yoga-nidra": [
    ["Body fully supported", 22, 50, 40, 76, "end"],
    ["Eyes closed, gaze inward", 78, 44, 20, 72, "start"],
    ["Arms and legs soft and heavy", 22, 72, 55, 82, "end"],
    ["Jaw unclenched", 78, 60, 22, 72, "start"],
    ["Follow the guided breath", 22, 34, 48, 74, "end"],
    ["Stay still until invited up", 78, 82, 60, 84, "start"]
  ],
  sarvangasana: [
    ["Legs stack over the hips", 78, 10, 52, 30, "start"],
    ["Chin soft toward the chest", 22, 76, 50, 94, "end"],
    ["Hands support the mid-back", 22, 58, 38, 90, "end"],
    ["Elbows shoulder-width", 78, 72, 64, 90, "start"],
    ["Weight in shoulders, not neck", 22, 88, 50, 98, "end"],
    ["Come down vertebra by vertebra", 78, 42, 52, 56, "start"]
  ],
  matsyasana: [
    ["Crown rests lightly", 22, 30, 28, 60, "end"],
    ["Chest lifts toward the sky", 78, 24, 52, 60, "start"],
    ["Weight in the elbows", 22, 58, 42, 80, "end"],
    ["Throat soft and open", 78, 44, 36, 60, "start"],
    ["Legs long and active", 78, 76, 80, 84, "start"],
    ["Breathe into the upper chest", 22, 82, 48, 70, "end"]
  ],
  "viparita-karani": [
    ["Legs rest up the wall", 78, 20, 72, 42, "start"],
    ["Hips close to the wall", 22, 50, 55, 80, "end"],
    ["Arms soft out to the sides", 22, 72, 36, 90, "end"],
    ["Shoulders and neck release", 78, 76, 32, 90, "start"],
    ["Soft bend in the knees ok", 78, 42, 70, 52, "start"],
    ["Breath settles naturally", 22, 34, 40, 82, "end"]
  ],
  "supta-baddha-konasana": [
    ["Crown long, jaw soft", 22, 14, 50, 38, "end"],
    ["Soles of the feet together", 78, 76, 50, 94, "start"],
    ["Knees fall open gently", 22, 58, 32, 84, "end"],
    ["Support thighs if needed", 78, 58, 70, 84, "start"],
    ["Hands rest on belly or sides", 22, 42, 48, 56, "end"],
    ["Breathe into the hips", 78, 30, 50, 62, "start"]
  ],
  pawanmuktasana: [
    ["Knees draw into the chest", 78, 24, 52, 60, "start"],
    ["Head heavy on the mat", 22, 50, 22, 74, "end"],
    ["Arms wrap the shins", 22, 34, 48, 60, "end"],
    ["Low back presses down", 78, 60, 50, 80, "start"],
    ["Shoulders soft", 22, 72, 30, 76, "end"],
    ["Rock gently if it feels good", 78, 82, 55, 72, "start"]
  ],
  gomukhasana: [
    ["Sit bones even on the mat", 22, 76, 50, 84, "end"],
    ["Knees stack, thighs cross", 78, 66, 48, 76, "start"],
    ["Top elbow reaches up", 78, 14, 58, 38, "start"],
    ["Bottom hand climbs the spine", 22, 50, 44, 54, "end"],
    ["Chest lifts, shoulders soft", 22, 30, 50, 42, "end"],
    ["Switch sides evenly", 78, 82, 55, 72, "start"]
  ],
  mandukasana: [
    ["Sit tall in Vajrasana first", 22, 24, 50, 52, "end"],
    ["Fists press near the navel", 78, 34, 48, 58, "start"],
    ["Fold forward on the exhale", 22, 50, 50, 56, "end"],
    ["Keep gentle abdominal pressure", 78, 54, 50, 60, "start"],
    ["Hips stay on the heels", 22, 76, 42, 90, "end"],
    ["Empty stomach only", 78, 82, 58, 72, "start"]
  ],
  makarasana: [
    ["Forehead or cheek on hands", 78, 20, 72, 42, "start"],
    ["Elbows wide, shoulders soft", 22, 38, 55, 56, "end"],
    ["Belly and chest rest down", 22, 58, 45, 74, "end"],
    ["Legs long and heavy", 78, 76, 72, 90, "start"],
    ["Breath soft into the back", 22, 76, 50, 70, "end"],
    ["Rest between stronger poses", 78, 50, 62, 62, "start"]
  ],
  "nadi-shodhana": [
    ["Sit tall, spine long", 22, 20, 50, 42, "end"],
    ["Right hand in Vishnu mudra", 78, 24, 64, 34, "start"],
    ["Close right nostril, inhale left", 22, 44, 48, 30, "end"],
    ["Close left, exhale right", 78, 50, 52, 30, "start"],
    ["Shoulders soft, jaw easy", 22, 66, 50, 50, "end"],
    ["Even, unforced breath", 78, 76, 55, 56, "start"]
  ],
  "anulom-vilom": [
    ["Spine tall, chest open", 22, 20, 50, 42, "end"],
    ["Alternate nostrils gently", 78, 24, 55, 30, "start"],
    ["No strain in the fingers", 22, 44, 64, 36, "end"],
    ["Equal inhale and exhale", 78, 50, 50, 46, "start"],
    ["Eyes soft or closed", 22, 66, 50, 24, "end"],
    ["Finish on an exhale", 78, 76, 55, 62, "start"]
  ],
  kapalabhati: [
    ["Sit tall, belly free", 22, 20, 50, 46, "end"],
    ["Sharp exhale, passive inhale", 78, 30, 50, 42, "start"],
    ["Pump from the lower belly", 22, 50, 50, 56, "end"],
    ["Shoulders stay quiet", 78, 50, 50, 40, "start"],
    ["Stop if dizzy; rest", 22, 76, 48, 72, "end"],
    ["Empty stomach preferred", 78, 76, 55, 82, "start"]
  ],
  bhastrika: [
    ["Spine long, chest open", 22, 20, 50, 42, "end"],
    ["Forceful inhale and exhale", 78, 30, 50, 36, "start"],
    ["Belly and chest move together", 22, 50, 50, 54, "end"],
    ["Keep the face soft", 78, 14, 50, 24, "start"],
    ["Pause if overheated", 22, 76, 48, 72, "end"],
    ["Learn pace from a teacher", 78, 76, 55, 82, "start"]
  ],
  bhramari: [
    ["Sit comfortably upright", 22, 20, 50, 42, "end"],
    ["Ears gently covered", 78, 20, 55, 26, "start"],
    ["Inhale fully through the nose", 22, 44, 50, 30, "end"],
    ["Exhale with a soft hum", 78, 44, 50, 34, "start"],
    ["Feel vibration in the skull", 22, 66, 50, 24, "end"],
    ["Jaw and brow stay soft", 78, 76, 50, 52, "start"]
  ],
  ujjayi: [
    ["Slight constriction at the throat", 22, 24, 50, 30, "end"],
    ["Ocean sound on inhale/exhale", 78, 24, 52, 32, "start"],
    ["Lips closed, breath through nose", 22, 44, 50, 26, "end"],
    ["Spine tall, chest open", 78, 50, 50, 46, "start"],
    ["Even length of breath", 22, 66, 50, 52, "end"],
    ["Never force the sound", 78, 76, 55, 62, "start"]
  ],
  sitali: [
    ["Curl the tongue (or purse lips)", 22, 20, 50, 26, "end"],
    ["Inhale cool air through the roll", 78, 24, 52, 28, "start"],
    ["Exhale gently through the nose", 22, 44, 50, 30, "end"],
    ["Sit tall, shoulders soft", 78, 50, 50, 46, "start"],
    ["Use when feeling heated", 22, 66, 48, 56, "end"],
    ["Close mouth if tongue won't curl", 78, 76, 55, 32, "start"]
  ],
  tratak: [
    ["Gaze softly at one point", 22, 20, 50, 26, "end"],
    ["Eyes steady, blink only as needed", 78, 24, 52, 28, "start"],
    ["Spine tall, jaw unclenched", 22, 44, 50, 42, "end"],
    ["Shoulders rest down", 78, 50, 50, 46, "start"],
    ["Then close eyes and see the afterimage", 22, 66, 48, 30, "end"],
    ["Stop if eyes feel strained", 78, 76, 55, 56, "start"]
  ],
  "brahma-mudra": [
    ["Sit tall, chin parallel to floor", 22, 20, 50, 26, "end"],
    ["Turn head slowly right, then left", 78, 24, 55, 28, "start"],
    ["Move with the breath", 22, 44, 50, 42, "end"],
    ["Shoulders stay quiet", 78, 50, 50, 46, "start"],
    ["No forcing the range", 22, 66, 48, 32, "end"],
    ["Return to center and rest", 78, 76, 50, 56, "start"]
  ],
  "surya-namaskar": [
    ["Begin in Mountain, breath linked", 22, 14, 42, 30, "end"],
    ["Fold, plank, and open the chest", 78, 30, 45, 52, "start"],
    ["Move steadily, not rushed", 22, 50, 42, 56, "end"],
    ["Knees down if wrists tire", 78, 58, 48, 86, "start"],
    ["Keep the neck soft throughout", 22, 72, 42, 24, "end"],
    ["Finish standing, breath calm", 78, 82, 45, 96, "start"]
  ],
  "brisk-walk": [
    ["Stand tall, gaze forward", 22, 14, 46, 22, "end"],
    ["Arms swing naturally", 78, 30, 58, 42, "start"],
    ["Land softly heel to toe", 22, 76, 42, 96, "end"],
    ["Stride even, not forced", 78, 58, 55, 82, "start"],
    ["Breathe through the nose when able", 22, 44, 48, 36, "end"],
    ["Keep shoulders relaxed", 78, 14, 48, 34, "start"]
  ],
  "vyayama-strength": [
    ["Feet hip-width, toes forward", 22, 82, 42, 98, "end"],
    ["Sit hips back as if to a chair", 78, 50, 55, 66, "start"],
    ["Knees track over the toes", 22, 58, 40, 86, "end"],
    ["Chest lifts, spine long", 78, 24, 52, 42, "start"],
    ["Weight in the heels", 78, 82, 60, 98, "start"],
    ["Arms help balance as needed", 22, 30, 64, 44, "end"]
  ],
  abhyanga: [
    ["Warm oil on the palms", 22, 24, 48, 42, "end"],
    ["Long strokes on the limbs", 78, 36, 55, 72, "start"],
    ["Circles on joints", 22, 50, 45, 56, "end"],
    ["Gentle on the abdomen", 78, 54, 48, 52, "start"],
    ["Rest 10 to 15 minutes after", 22, 76, 48, 82, "end"],
    ["Bath or shower with warm water", 78, 82, 55, 92, "start"]
  ],
  dinacharya: [
    ["Rise with a steady morning rhythm", 22, 20, 50, 46, "end"],
    ["Tongue scrape, rinse, hydrate", 78, 30, 55, 52, "start"],
    ["Move the body before screens", 22, 50, 50, 62, "end"],
    ["Eat at regular times", 78, 58, 55, 66, "start"],
    ["Wind down before late night", 22, 76, 48, 76, "end"],
    ["Sleep on a consistent schedule", 78, 82, 55, 86, "start"]
  ]
};

const FALLBACK = [
  ["Spine long, crown lifts", 6, 16, 50, 22, "end"],
  ["Shoulders soft, chest open", 94, 24, 55, 36, "start"],
  ["Core lightly engaged", 6, 48, 48, 52, "end"],
  ["Breath even through the nose", 94, 50, 52, 46, "start"],
  ["Press evenly through the base", 6, 80, 45, 96, "end"],
  ["Hold with ease, never force", 94, 82, 55, 86, "start"]
];

function esc(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Labels: the journal's UI font, large enough to read when the 640-wide diagram
 * is scaled down in its panel (15 units of Georgia read 7 to 9 px). Each label
 * wraps to the room beside the figure, so no line runs past the canvas edge.
 */
const LABEL_FONT = "Inter, 'Segoe UI', system-ui, sans-serif";
const LABEL_SIZE = 22;
const LINE_H = LABEL_SIZE * 1.15;
/** A generous average glyph width for the UI font at LABEL_SIZE. */
const CHAR_W = LABEL_SIZE * 0.58;
/** Room kept from the canvas edge and from the figure's box. */
const EDGE = 10;
/** A text line's height above and below its baseline, as the browser draws the UI font. */
const ASCENT = LABEL_SIZE * 1.1;
const DESCENT = LABEL_SIZE * 0.3;
/** Space kept between two labels. */
const GAP = 6;

function wrapLabel(label, max = 22) {
  const words = label.split(" ");
  const lines = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (next.length > max && cur) {
      lines.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

function buildSvg(id) {
  const silKey = BY_ID_SIL[id] || "mountain";
  const sil = SILS[silKey];
  const cues = CUES[id] || FALLBACK;

  // Silhouette sits in center band of canvas
  const silX = 220;
  const silY = 70;
  const silW = 200;
  const silH = 360;

  const pctX = (p) => (p / 100) * W;
  const pctY = (p) => (p / 100) * H;
  // Body anchors map into silhouette box
  const bodyX = (p) => silX + (p / 100) * silW;
  const bodyY = (p) => silY + (p / 100) * silH;

  // Lay the labels out first. Each wraps to its room beside the figure. The two
  // side columns are stacked top to bottom (a label never overlaps the one above
  // it) and a column that runs past the bottom edge moves up as a whole; a middle
  // label (above or below the figure) then moves clear of any label it meets.
  const minTop = EDGE + ASCENT;
  const maxBase = (n) => H - EDGE - DESCENT - (n - 1) * LINE_H;
  const items = cues.map((cue, order) => {
    const [label, lx, ly, , , anchor] = cue;
    const tx = anchor === "start" ? silX + silW + EDGE : anchor === "middle" ? pctX(lx) : silX - EDGE;
    const room = anchor === "start" ? W - tx - EDGE : anchor === "middle" ? 2 * Math.min(tx, W - tx) - 2 * EDGE : tx - EDGE;
    const lines = wrapLabel(label, Math.max(8, Math.floor(room / CHAR_W)));
    const width = Math.max(...lines.map((ln) => ln.length)) * CHAR_W;
    const left = anchor === "start" ? tx : anchor === "middle" ? tx - width / 2 : tx - width;
    const ty = Math.min(Math.max(pctY(ly), minTop), maxBase(lines.length));
    return { cue, order, anchor, tx, ty, lines, left, width };
  });
  const box = (it) => ({
    l: it.left,
    r: it.left + it.width,
    top: it.ty - ASCENT,
    bot: it.ty + (it.lines.length - 1) * LINE_H + DESCENT
  });
  for (const side of ["end", "start"]) {
    const col = items.filter((it) => it.anchor === side).sort((a, b) => a.ty - b.ty);
    let floor = -Infinity;
    for (const it of col) {
      it.ty = Math.max(it.ty, floor + GAP + ASCENT);
      floor = box(it).bot;
    }
    const over = col.length ? box(col[col.length - 1]).bot - (H - EDGE) : 0;
    if (over > 0) for (const it of col) it.ty = Math.max(minTop, it.ty - over);
  }
  const placed = items.filter((it) => it.anchor !== "middle").map(box);
  for (const it of items.filter((x) => x.anchor === "middle")) {
    const hits = () => placed.find((p) => { const b = box(it); return b.l < p.r && b.r > p.l && b.top < p.bot + GAP && b.bot + GAP > p.top; });
    for (let guard = 0, other = hits(); other && guard < 6; guard++, other = hits()) {
      const below = other.bot + GAP + ASCENT;
      it.ty = below <= maxBase(it.lines.length) ? below : other.top - GAP - DESCENT - (it.lines.length - 1) * LINE_H;
    }
    placed.push(box(it));
  }
  const laid = items;

  let annot = "";
  for (const { cue, tx, ty, lines } of laid) {
    const [, , , bx, by, anchor] = cue;
    const ax = bodyX(bx);
    const ay = bodyY(by);
    const textAnchor = anchor === "start" ? "start" : anchor === "middle" ? "middle" : "end";
    // slight inset from text toward body
    const sx =
      anchor === "start" ? tx - 4 : anchor === "middle" ? tx : tx + 4;
    // A middle label's line leaves from the edge of its text that faces the body, not through it.
    const sy =
      anchor === "middle" ? (ay < ty ? ty - ASCENT : ty + (lines.length - 1) * LINE_H + DESCENT) : ty;

    annot += `
    <line x1="${sx.toFixed(1)}" y1="${sy.toFixed(1)}" x2="${ax.toFixed(1)}" y2="${ay.toFixed(1)}"
      stroke="${FILL}" stroke-width="1.6" stroke-dasharray="4 3.5" stroke-linecap="round" opacity="0.85"/>
    <circle cx="${ax.toFixed(1)}" cy="${ay.toFixed(1)}" r="4.2" fill="none" stroke="${FILL}" stroke-width="1.8"/>
    <circle cx="${ax.toFixed(1)}" cy="${ay.toFixed(1)}" r="2" fill="${FILL}"/>
    <text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="${textAnchor}"
      font-family="${LABEL_FONT}" font-size="${LABEL_SIZE}" fill="${INK}">`;
    lines.forEach((ln, i) => {
      const dy = i === 0 ? "0" : "1.15em";
      annot += `<tspan x="${tx.toFixed(1)}" dy="${dy}">${esc(ln)}</tspan>`;
    });
    annot += `</text>`;
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(id)} form guide">
  <rect width="100%" height="100%" fill="${BG}"/>
  <g transform="translate(${silX} ${silY}) scale(${silW / 100} ${silH / 120})">
    ${sil}
  </g>
  ${annot}
</svg>
`;
}

fs.mkdirSync(OUT_DIR, { recursive: true });

const ids = Object.keys(BY_ID_SIL);
let n = 0;
for (const id of ids) {
  const file = path.join(OUT_DIR, `${id}.svg`);
  fs.writeFileSync(file, buildSvg(id), "utf8");
  n++;
}

// Patch manifest
let manifest = {};
if (fs.existsSync(MANIFEST)) {
  const raw = fs.readFileSync(MANIFEST, "utf8").replace(/^\uFEFF/, "");
  manifest = JSON.parse(raw);
}
const now = new Date().toISOString();
for (const id of ids) {
  const formFile = `/yoga/form/${id}.svg`;
  if (!manifest[id]) {
    manifest[id] = {
      practiceId: id,
      file: `/yoga/${id}.jpg`,
      formFile,
      licence: "Generated for Health Journal",
      artist: "Form diagram",
      sourcePage: "",
      commonsTitle: `form-${id}`,
      fetchedAt: now,
      note: "form diagram"
    };
  } else {
    manifest[id].formFile = formFile;
    manifest[id].formFetchedAt = now;
  }
}
fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + "\n", "utf8");

console.log(`Wrote ${n} form SVGs → ${path.relative(ROOT, OUT_DIR)}`);
console.log(`Patched formFile in manifest (${Object.keys(manifest).length} entries)`);
