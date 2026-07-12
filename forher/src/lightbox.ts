import { el } from "./util";

let box: HTMLDivElement | null = null;
let imgEl: HTMLImageElement | null = null;

export function openLightbox(src: string) {
  if (!box) {
    imgEl = el("img", { alt: "" }) as HTMLImageElement;
    box = el("div", { class: "lightbox", onClick: closeLightbox }, imgEl) as HTMLDivElement;
    document.body.appendChild(box);
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeLightbox();
    });
  }
  imgEl!.src = src;
  requestAnimationFrame(() => box!.classList.add("show"));
}

export function closeLightbox() {
  box?.classList.remove("show");
}
