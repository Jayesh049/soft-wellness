import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const p = join(process.cwd(), "frontend/components/report/journal/PlanView.tsx");
let s = readFileSync(p, "utf8");

if (!s.includes("function yogaImgSrc")) {
  s = s.replace(
    `type ImageEntry = {
  file: string;
  licence: string;
  artist: string;
  sourcePage: string;
};`,
    `type ImageEntry = {
  file: string;
  licence: string;
  artist: string;
  sourcePage: string;
  fetchedAt?: string;
};

function yogaImgSrc(image?: ImageEntry): string | undefined {
  if (!image?.file) return undefined;
  const v = image.fetchedAt ? encodeURIComponent(image.fetchedAt.slice(0, 19)) : "studio";
  return \`\${image.file}?v=\${v}\`;
}`
  );
}

s = s.replace(
  `  const [broken, setBroken] = useState(false);
  if (image && !broken) {
    return (
      <figure className={\`hj-plan-media \${className}\`.trim()} style={{ width: size, height: size }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={image.file} alt={\`\${practice.name} — \${practice.english}\`} onError={() => setBroken(true)} loading="lazy" />
      </figure>
    );
  }`,
  `  const [broken, setBroken] = useState(false);
  const src = yogaImgSrc(image);
  if (src && !broken) {
    return (
      <figure className={\`hj-plan-media \${className}\`.trim()} style={{ width: size, height: size }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={\`\${practice.name} — \${practice.english}\`} onError={() => setBroken(true)} loading="lazy" />
      </figure>
    );
  }`
);

const oldFetch =
  "if (d?.ok && d.protocol) setData({ protocol: d.protocol, practices: d.practices ?? [], images: d.images ?? {} });";
const newFetch = `if (d?.ok && d.protocol) {
          const apiImages = (d.images ?? {}) as Record<string, ImageEntry>;
          const apply = (images: Record<string, ImageEntry>) =>
            setData({ protocol: d.protocol, practices: d.practices ?? [], images });
          if (Object.keys(apiImages).length) apply(apiImages);
          else {
            void fetch("/yoga/manifest.json")
              .then((r) => (r.ok ? r.json() : {}))
              .then((local) =>
                apply((local && typeof local === "object" ? local : {}) as Record<string, ImageEntry>)
              )
              .catch(() => apply({}));
          }
        }`;

if (!s.includes(oldFetch)) {
  console.error("fetch block not found");
  process.exit(1);
}
s = s.replace(oldFetch, newFetch);

writeFileSync(p, s);
console.log("PlanView patched OK");
