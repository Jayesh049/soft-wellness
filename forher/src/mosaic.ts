import { el, loadImage } from "./util";
import type { Content, Photo } from "./content";

interface Sec { id: string; label: string; el: HTMLElement; activate?: () => void; }

export function createMosaic(c: Content, photos: Photo[]): Sec {
  const canvas = el("canvas", { class: "mosaic-canvas" }) as HTMLCanvasElement;
  const clear = el("img", { class: "mosaic-clear", alt: "" }) as HTMLImageElement;
  const wrap = el("div", { class: "mosaic-wrap" }, canvas, clear);

  const targetIdx = Math.min(c.mosaic.targetIndex, photos.length - 1);
  const targetPhoto = photos[targetIdx] ?? photos[0];

  const toggle = el("button", { class: "pill-toggle" }, c.mosaic.far) as HTMLButtonElement;
  let showingClear = false;
  toggle.addEventListener("click", () => {
    showingClear = !showingClear;
    wrap.classList.toggle("show-clear", showingClear);
    toggle.textContent = showingClear ? c.mosaic.near : c.mosaic.far;
  });

  const sec = el(
    "section",
    { class: "section", id: "mosaic" },
    el("h2", { class: "section-title" }, c.mosaic.title),
    el("p", { class: "section-cap" }, c.mosaic.caption),
    wrap,
    toggle
  );

  async function build() {
    const target = await loadImage(targetPhoto.full);
    clear.src = targetPhoto.full;

    const aspect = target.naturalWidth / target.naturalHeight || 1;
    const CW = 900;
    const CH = Math.round(CW / aspect);
    canvas.width = CW;
    canvas.height = CH;
    const ctx = canvas.getContext("2d")!;

    const cols = 48;
    const cellW = CW / cols;
    const rows = Math.max(1, Math.round(CH / cellW));
    const cellH = CH / rows;

    // sample target colours at cell resolution
    const tmp = document.createElement("canvas");
    tmp.width = cols;
    tmp.height = rows;
    const tctx = tmp.getContext("2d")!;
    tctx.drawImage(target, 0, 0, cols, rows);
    const data = tctx.getImageData(0, 0, cols, rows).data;

    // preload tile images
    const tiles = await Promise.all(
      photos.map((p) => loadImage(p.tile).catch(() => null))
    );

    // precompute the assembly order (random reveal)
    const cells: { col: number; row: number }[] = [];
    for (let r = 0; r < rows; r++) for (let col = 0; col < cols; col++) cells.push({ col, row: r });
    for (let i = cells.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [cells[i], cells[j]] = [cells[j], cells[i]];
    }

    function nearestTile(r: number, g: number, b: number): number {
      let best = 0, bestD = Infinity;
      for (let k = 0; k < photos.length; k++) {
        const [pr, pg, pb] = photos[k].color;
        const d = (pr - r) ** 2 + (pg - g) ** 2 + (pb - b) ** 2;
        if (d < bestD) { bestD = d; best = k; }
      }
      return best;
    }

    let drawn = 0;
    const perFrame = Math.max(20, Math.ceil(cells.length / 60));
    function step() {
      const end = Math.min(drawn + perFrame, cells.length);
      for (; drawn < end; drawn++) {
        const { col, row } = cells[drawn];
        const idx = (row * cols + col) * 4;
        const r = data[idx], g = data[idx + 1], b = data[idx + 2];
        const tImg = tiles[nearestTile(r, g, b)];
        const x = col * cellW, y = row * cellH;
        if (tImg) {
          ctx.drawImage(tImg, x, y, cellW + 1, cellH + 1);
          // tint toward the target colour so the portrait stays recognizable
          ctx.fillStyle = `rgba(${r},${g},${b},0.4)`;
          ctx.fillRect(x, y, cellW + 1, cellH + 1);
        } else {
          ctx.fillStyle = `rgb(${r},${g},${b})`;
          ctx.fillRect(x, y, cellW + 1, cellH + 1);
        }
      }
      if (drawn < cells.length) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  return { id: "mosaic", label: "तस्वीर", el: sec, activate: () => void build() };
}
