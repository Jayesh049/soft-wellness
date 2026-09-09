import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const p = join(process.cwd(), "frontend/components/report/journal/LifestyleView.tsx");
let s = readFileSync(p, "utf8");

const old = `    void fetch(apiUrl("/api/lifestyle/practices"))
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d?.ok) {
          setRegistry({ practices: d.practices ?? [], images: d.images ?? {} });
        }
      })
      .catch(() => undefined);`;

const neu = `    void fetch(apiUrl("/api/lifestyle/practices"))
      .then((r) => (r.ok ? r.json() : null))
      .then(async (d) => {
        if (cancelled || !d?.ok) return;
        let images = (d.images ?? {}) as Record<string, ImageEntry>;
        if (!Object.keys(images).length) {
          try {
            const local = await fetch("/yoga/manifest.json").then((r) => (r.ok ? r.json() : {}));
            if (local && typeof local === "object") images = local as Record<string, ImageEntry>;
          } catch {
            /* keep empty — PoseFigure fallback */
          }
        }
        setRegistry({ practices: d.practices ?? [], images });
      })
      .catch(() => undefined);`;

if (!s.includes(old)) {
  console.error("lifestyle fetch block not found");
  process.exit(1);
}
s = s.replace(old, neu);
writeFileSync(p, s);
console.log("LifestyleView patched OK");
