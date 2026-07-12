import { el } from "./util";
import type { Content, Photo } from "./content";

interface Sec { id: string; label: string; el: HTMLElement; activate?: () => void; }

export function createReel(c: Content, photos: Photo[]): Sec {
  const layerA = el("div", { class: "reel-layer" });
  const layerB = el("div", { class: "reel-layer" });
  const cap = el("div", { class: "reel-cap" });
  const stage = el("div", { class: "reel-stage" }, layerA, layerB, cap);

  const sec = el(
    "section",
    { class: "section", id: "reel" },
    el("h2", { class: "section-title" }, c.reel.title),
    stage
  );

  let idx = 0;
  let showA = true;
  let timer: number | null = null;

  function show(i: number) {
    const top = showA ? layerA : layerB;
    const bottom = showA ? layerB : layerA;
    top.style.backgroundImage = `url(${photos[i].full})`;
    top.classList.remove("kb");
    void top.offsetWidth; // restart Ken Burns
    top.classList.add("show", "kb");
    bottom.classList.remove("show");
    showA = !showA;

    cap.style.opacity = "0";
    const caps = c.reel.captions;
    window.setTimeout(() => {
      cap.textContent = caps[i % caps.length] ?? "";
      cap.style.opacity = "1";
    }, 500);
  }

  function start() {
    if (timer || photos.length === 0) return;
    show(0);
    timer = window.setInterval(() => {
      idx = (idx + 1) % photos.length;
      show(idx);
    }, 5200);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && timer) { clearInterval(timer); timer = null; }
      else if (!document.hidden && !timer) start();
    });
  }

  return { id: "reel", label: "यादें", el: sec, activate: start };
}
