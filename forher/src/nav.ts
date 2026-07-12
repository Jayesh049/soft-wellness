import { el } from "./util";
import type { AudioCtl } from "./audio";

export interface NavItem { id: string; label: string; el: HTMLElement; }

export function setupNav(items: NavItem[], audio: AudioCtl) {
  // section dots
  const dots = items.map((it) =>
    el("button", {
      title: it.label,
      "aria-label": it.label,
      onClick: () => it.el.scrollIntoView({ behavior: "smooth" }),
    })
  );
  const nav = el("nav", { class: "nav-dots", "aria-label": "navigation" }, ...dots);
  document.body.appendChild(nav);

  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          const idx = items.findIndex((it) => it.el === e.target);
          dots.forEach((d, i) => d.classList.toggle("active", i === idx));
        }
      });
    },
    { threshold: 0.5 }
  );
  items.forEach((it) => io.observe(it.el));

  // music button (the "navigator")
  const music = el("button", {
    class: "music-btn",
    title: "संगीत",
    "aria-label": "music",
    onClick: () => audio.toggle(),
  }, "♪") as HTMLButtonElement;
  document.body.appendChild(music);
  audio.onChange((playing) => music.classList.toggle("playing", playing));
}
