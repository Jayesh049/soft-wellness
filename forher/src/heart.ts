import { el } from "./util";
import { openLightbox } from "./lightbox";
import type { Content, Photo } from "./content";

interface Sec { id: string; label: string; el: HTMLElement; activate?: () => void; }

// Sample points that fill the classic implicit heart curve.
function heartPoints(step: number): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = [];
  for (let y = 1.25; y >= -1.4; y -= step) {
    for (let x = -1.35; x <= 1.35; x += step) {
      const a = x * x + y * y - 1;
      if (a * a * a - x * x * y * y * y <= 0) pts.push({ x, y });
    }
  }
  return pts;
}

export function createHeart(c: Content, photos: Photo[]): Sec {
  const stage = el("div", { class: "heart-stage" });
  const sec = el(
    "section",
    { class: "section", id: "heart" },
    el("h2", { class: "section-title" }, c.heart.title),
    el("p", { class: "section-cap" }, c.heart.caption),
    stage
  );

  function build() {
    const size = stage.clientWidth || 520;
    const pts = heartPoints(0.16);
    const cols = 2.7;
    const tileSize = Math.max(20, (size / (2.7 / 0.16)) * 1.15);
    stage.style.setProperty("--ts", `${tileSize}px`);
    const cx = size / 2;
    const cy = size * 0.46;
    const sx = size / cols;
    const sy = size / cols;

    pts.forEach((p, i) => {
      const photo = photos[i % photos.length];
      const px = cx + p.x * sx - tileSize / 2;
      const py = cy - p.y * sy - tileSize / 2;
      // random "from the sky" start offset
      const ang = Math.random() * Math.PI * 2;
      const dist = 320 + Math.random() * 360;
      const tile = el("img", {
        class: "htile",
        src: photo.tile,
        alt: "",
        loading: "lazy",
        style: {
          left: `${px}px`,
          top: `${py}px`,
          "--sx": `${Math.cos(ang) * dist}px`,
          "--sy": `${Math.sin(ang) * dist - 120}px`,
          "--sr": `${(Math.random() * 60 - 30).toFixed(1)}deg`,
        },
        onClick: () => openLightbox(photo.full),
      }) as HTMLImageElement;
      stage.appendChild(tile);
      // staggered fly-in
      window.setTimeout(() => tile.classList.add("placed"), 120 + i * 11);
    });
  }

  return { id: "heart", label: "दिल", el: sec, activate: build };
}
