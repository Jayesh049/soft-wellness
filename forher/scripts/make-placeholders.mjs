// Generates pretty gradient placeholder photos so you can preview the site
// before adding her real pictures. Delete photos/demo-*.png when you add real ones.
import sharp from "sharp";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const photosDir = path.resolve(__dirname, "..", "photos");
const N = Number(process.argv[2] || 16);

const hues = [
  [255, 140, 170], [255, 170, 120], [200, 150, 255], [140, 200, 255],
  [255, 210, 120], [150, 230, 190], [255, 120, 150], [180, 170, 255],
];

const svg = (i, c1, c2) => `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="rgb(${c1})"/><stop offset="1" stop-color="rgb(${c2})"/>
  </linearGradient></defs>
  <rect width="900" height="900" fill="url(#g)"/>
  <text x="450" y="445" font-size="220" text-anchor="middle" fill="rgba(255,255,255,.9)">❤</text>
  <text x="450" y="600" font-size="96" text-anchor="middle" fill="rgba(255,255,255,.95)" font-family="sans-serif" font-weight="bold">${i}</text>
</svg>`;

async function main() {
  await fs.mkdir(photosDir, { recursive: true });
  for (let i = 1; i <= N; i++) {
    const a = hues[i % hues.length];
    const b = hues[(i * 3 + 2) % hues.length];
    const c1 = a.join(",");
    const c2 = b.map((x) => Math.min(255, x + 35)).join(",");
    await sharp(Buffer.from(svg(i, c1, c2)))
      .png()
      .toFile(path.join(photosDir, `demo-${String(i).padStart(2, "0")}.png`));
  }
  console.log(`\n✨ Created ${N} placeholder photos in photos/.`);
  console.log("   Now run:  npm run dev");
  console.log("   Delete photos/demo-*.png when you add her real photos.\n");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
