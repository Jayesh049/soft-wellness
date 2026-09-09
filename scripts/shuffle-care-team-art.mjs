/**
 * Daily Care Team art shuffle.
 *
 * Same formula as frontend/lib/care-team-art.ts:
 *   seed = FNV-1a(dayOfYear + hospitalId)
 *   leaf PNG and hospital sign rotate every calendar day, unique per hospital.
 *
 * Unique leaves (1000 hospitals → 1000 sprigs) are generated in the app at
 * render time from that seed — no live image model. Pass --preview 1000 to
 * write SVG files and prove uniqueness.
 *
 *   node scripts/shuffle-care-team-art.mjs
 *   node scripts/shuffle-care-team-art.mjs --preview 1000
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const LEAVES = [
  "/soft-wellness/care-team/leaves/leaf-01.png",
  "/soft-wellness/care-team/leaves/leaf-02.png",
  "/soft-wellness/care-team/leaves/leaf-03.png",
  "/soft-wellness/care-team/leaves/leaf-04.png",
  "/soft-wellness/care-team/leaves/leaf-05.png",
  "/soft-wellness/care-team/leaves/leaf-06.png",
  "/soft-wellness/care-team/leaves/leaf-07.png",
];

const SIGNS = [
  "/soft-wellness/care-team/signs/sign-01.png",
  "/soft-wellness/care-team/signs/sign-02.png",
  "/soft-wellness/care-team/signs/sign-03.png",
  "/soft-wellness/care-team/signs/sign-04.png",
  "/soft-wellness/care-team/signs/sign-05.png",
];

const PALETTES = [
  ["#6f8f62", "#8eab78", "#c5d4a4"],
  ["#4f7348", "#7a9a62", "#d7e3b8"],
  ["#5c7a4a", "#a3b87a", "#e4edd0"],
  ["#3e563c", "#7d9a6a", "#cfe0b6"],
  ["#6a8a58", "#b7c98a", "#e8f0d4"],
  ["#58724a", "#9cb07a", "#dce8c4"],
  ["#70845c", "#c4b07a", "#efe6c8"],
];

function dayOfYear(now = new Date()) {
  const start = new Date(now.getFullYear(), 0, 0);
  return Math.abs(Math.floor((now.getTime() - start.getTime()) / 86400000));
}

function fnv1a(input) {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function careTeamArtSeed(hospitalId, now = new Date()) {
  return fnv1a(`${dayOfYear(now)}::${hospitalId}`);
}

function leafSpecForHospital(hospitalId, now = new Date()) {
  const seed = careTeamArtSeed(hospitalId, now);
  const rand = mulberry32(seed);
  const palette = PALETTES[Math.floor(rand() * PALETTES.length)];
  const count = 5 + Math.floor(rand() * 7);
  const lean = (rand() - 0.5) * 18;
  const c1x = 28 + rand() * 36;
  const c1y = 22 + rand() * 28;
  const c2x = 88 + rand() * 40;
  const c2y = 18 + rand() * 32;
  const endX = 168 + rand() * 22;
  const endY = 24 + rand() * 26;
  const stem = `M8 ${36 + rand() * 10} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${endX} ${endY}`;
  const leaflets = [];
  for (let i = 0; i < count; i++) {
    const t = 0.12 + (i / Math.max(1, count - 1)) * 0.82;
    const side = i % 2 === 0 ? 1 : -1;
    const x = 18 + t * 160 + (rand() - 0.5) * 8;
    const y = 34 + Math.sin(t * Math.PI) * (side * (10 + rand() * 10)) + (rand() - 0.5) * 6;
    leaflets.push({
      x,
      y,
      rx: 9 + rand() * 11,
      ry: 4 + rand() * 6,
      rot: lean + side * (18 + rand() * 36) + (t - 0.5) * 20,
      color: palette[i % palette.length],
      opacity: 0.72 + rand() * 0.26,
      pointed: rand() > 0.45,
    });
  }
  const blobs = [];
  const blobCount = 3 + Math.floor(rand() * 4);
  for (let i = 0; i < blobCount; i++) {
    blobs.push({
      cx: 24 + rand() * 150,
      cy: 16 + rand() * 40,
      r: 10 + rand() * 18,
      color: palette[Math.floor(rand() * palette.length)],
      opacity: 0.12 + rand() * 0.18,
    });
  }
  return {
    seed,
    stem,
    stemColor: "#8a6a48",
    leaflets,
    blobs,
    wash: LEAVES[seed % LEAVES.length],
    sign: SIGNS[(seed >>> 8) % SIGNS.length],
  };
}

function leafSvgMarkup(spec, uid) {
  const blobs = spec.blobs
    .map(
      (b) =>
        `<circle cx="${b.cx.toFixed(1)}" cy="${b.cy.toFixed(1)}" r="${b.r.toFixed(1)}" fill="${b.color}" opacity="${b.opacity.toFixed(2)}" filter="url(#${uid}-soft)"/>`
    )
    .join("");
  const leaflets = spec.leaflets
    .map((l) => {
      const transform = `transform="rotate(${l.rot.toFixed(1)} ${l.x.toFixed(1)} ${l.y.toFixed(1)})"`;
      const filter = `filter="url(#${uid}-soft)"`;
      if (l.pointed) {
        const tip = (l.x + l.rx).toFixed(1);
        const top = (l.y - l.ry).toFixed(1);
        const bot = (l.y + l.ry).toFixed(1);
        return `<path d="M${l.x.toFixed(1)} ${top} Q ${tip} ${l.y.toFixed(1)} ${l.x.toFixed(1)} ${bot} Q ${(l.x - l.rx * 0.35).toFixed(1)} ${l.y.toFixed(1)} ${l.x.toFixed(1)} ${top}" fill="${l.color}" opacity="${l.opacity.toFixed(2)}" ${transform} ${filter}/>`;
      }
      return `<ellipse cx="${l.x.toFixed(1)}" cy="${l.y.toFixed(1)}" rx="${l.rx.toFixed(1)}" ry="${l.ry.toFixed(1)}" fill="${l.color}" opacity="${l.opacity.toFixed(2)}" ${transform} ${filter}/>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 70" aria-hidden="true">
  <defs>
    <filter id="${uid}-soft" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="0.7"/>
    </filter>
  </defs>
  ${blobs}
  <path d="${spec.stem}" fill="none" stroke="${spec.stemColor}" stroke-width="1.35" stroke-linecap="round" opacity="0.85"/>
  ${leaflets}
</svg>`;
}

const now = new Date();
const day = dayOfYear(now);
const samples = [
  "osm-node-1",
  "osm-way-2",
  "rag-Apollo-Chennai",
  "demo-hospital-a",
  "demo-hospital-b",
];

console.log(`Care Team daily shuffle — day ${day} (${now.toDateString()})`);
console.log("hospitalId\t\tleaf PNG\t\tsign PNG\t\tseed");
for (const id of samples) {
  const spec = leafSpecForHospital(id, now);
  console.log(`${id}\t${spec.wash.split("/").pop()}\t${spec.sign.split("/").pop()}\t${spec.seed}`);
}

const previewFlag = process.argv.indexOf("--preview");
const count =
  previewFlag >= 0 ? Math.max(1, Number(process.argv[previewFlag + 1] || 1000)) : 0;

if (count > 0) {
  const outDir = join(process.cwd(), "tmp", "care-team-leaves");
  mkdirSync(outDir, { recursive: true });
  const seen = new Set();
  for (let i = 0; i < count; i++) {
    const id = `hospital-${i + 1}`;
    const spec = leafSpecForHospital(id, now);
    const svg = leafSvgMarkup(spec, `h${i + 1}`);
    writeFileSync(join(outDir, `leaf-${String(i + 1).padStart(4, "0")}.svg`), svg);
    seen.add(svg.replace(/id="h\d+-soft"/g, 'id="x-soft"').replace(/url\(#h\d+-soft\)/g, "url(#x-soft)"));
  }
  console.log(`Wrote ${count} unique-seed leaves to ${outDir}`);
  console.log(`Distinct SVG shapes: ${seen.size} / ${count}`);
} else {
  console.log("");
  console.log("The app generates a unique sprig per hospital on every page load.");
  console.log("1000 hospitals → 1000 leaves. Preview files: node scripts/shuffle-care-team-art.mjs --preview 1000");
}
