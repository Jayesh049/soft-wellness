/**
 * Replace yoga practice photos with pose-accurate Pexels lifestyle shots
 * (soft home/studio light — mockup aesthetic + correct posture).
 */
import { writeFileSync, mkdirSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const OUT_DIR = join(ROOT, "frontend", "public", "yoga");
mkdirSync(OUT_DIR, { recursive: true });

/** Curated for correct posture + lifestyle look */
const MAP = {
  tadasana: { id: 4793329, artist: "Anete Lusina", note: "mountain / standing arms up" },
  bhujangasana: { id: 6454069, artist: "Marta Wave", note: "cobra / upward dog studio" },
  paschimottanasana: { id: 3822196, artist: "Elina Fairytale", note: "seated forward fold" },
  "ardha-matsyendrasana": { id: 4324025, artist: "Mikhail Nilov", note: "seated twist" },
  mandukasana: { id: 3822865, artist: "Elly Fairytale", note: "hip-opener floor" },
  dhanurasana: { id: 6454071, artist: "Marta Wave", note: "backbend floor" },
  "setu-bandhasana": { id: 5012074, artist: "Anna Shvets", note: "bridge pose" },
  sarvangasana: { id: 4498155, artist: "cottonbro studio", note: "legs elevated / invert vibe" },
  matsyasana: { id: 3822863, artist: "Elly Fairytale", note: "chest opener floor" },
  "viparita-karani": { id: 4498150, artist: "cottonbro studio", note: "legs-up style" },
  vrikshasana: { id: 4938111, artist: "Yaroslav Shuraev", note: "tree pose balance" },
  virabhadrasana: { id: 6739083, artist: "Polina Tankilevitch", note: "warrior pose" },
  anjaneyasana: { id: 3822905, artist: "Elly Fairytale", note: "low lunge" },
  gomukhasana: { id: 4324026, artist: "Mikhail Nilov", note: "seated shoulder stretch" },
  "supta-baddha-konasana": { id: 3822621, artist: "Elly Fairytale", note: "reclined restorative" },
  pawanmuktasana: { id: 3823076, artist: "Elly Fairytale", note: "knees-to-chest" },
  makarasana: { id: 6454080, artist: "Marta Wave", note: "prone rest" },
  balasana: { id: 4498172, artist: "Kaboompics", note: "child pose" },
  shavasana: { id: 6787209, artist: "Thirdman", note: "savasana rest" },
  "yoga-nidra": { id: 6787212, artist: "Thirdman", note: "guided rest" },
  tratak: { id: 4534683, artist: "Ron Lach", note: "focused meditation" },
  "nadi-shodhana": { id: 3759657, artist: "Karolina Grabowska", note: "pranayama seated" },
  kapalabhati: { id: 3822623, artist: "Elly Fairytale", note: "breathwork seated" },
  bhastrika: { id: 4056725, artist: "Cliff Booth", note: "energizing breath" },
  "anulom-vilom": { id: 6787202, artist: "Thirdman", note: "alternate-nostril style" },
  bhramari: { id: 6787357, artist: "Thirdman", note: "calm breath" },
  ujjayi: { id: 3097292, artist: "Marcus Aurelius", note: "ocean breath" },
  sitali: { id: 3097288, artist: "Marcus Aurelius", note: "cooling breath" },
  "brahma-mudra": { id: 3094230, artist: "Marcus Aurelius", note: "neck / mudra" },
  "surya-namaskar": { id: 4056535, artist: "Cliff Booth", note: "sun salute flow" },
  "brisk-walk": { id: 1374064, artist: "Andrea Piacquadio", note: "outdoor walk" },
  "vyayama-strength": { id: 4498604, artist: "cottonbro studio", note: "strength" },
  abhyanga: { id: 3775593, artist: "Cottonbro", note: "self-care" },
  dinacharya: { id: 6787206, artist: "Thirdman", note: "morning ritual" }
};

const UA = "AgentsAssemble/1.0 (health education; yoga lifestyle assets)";
const manifest = {};
let ok = 0;
let fail = 0;

for (const [practiceId, meta] of Object.entries(MAP)) {
  const url = `https://images.pexels.com/photos/${meta.id}/pexels-photo-${meta.id}.jpeg?auto=compress&cs=tinysrgb&w=1200`;
  const file = `${practiceId}.jpg`;
  const dest = join(OUT_DIR, file);
  try {
    execFileSync("curl", ["-sL", "--max-time", "45", "-A", UA, "-o", dest, url], {
      stdio: ["ignore", "ignore", "pipe"]
    });
    const size = statSync(dest).size;
    if (size < 2000) throw new Error(`too small (${size}b)`);
    manifest[practiceId] = {
      practiceId,
      file: `/yoga/${file}`,
      licence: "Pexels License",
      artist: meta.artist,
      sourcePage: `https://www.pexels.com/photo/${meta.id}/`,
      commonsTitle: `pexels-${meta.id}`,
      fetchedAt: new Date().toISOString(),
      note: meta.note
    };
    ok++;
    console.log(`✓ ${practiceId} ← ${meta.id} (${Math.round(size / 1024)} KB)`);
  } catch (e) {
    fail++;
    console.error(`✗ ${practiceId}: ${e.message || e}`);
  }
}

writeFileSync(join(OUT_DIR, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(`\nDone: ${ok} ok, ${fail} failed. Manifest written.`);
