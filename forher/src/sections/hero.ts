import { el } from "../util";
import type { Content } from "../content";

interface Sec { id: string; label: string; el: HTMLElement; activate?: () => void; }

export function createHero(c: Content): Sec {
  const sec = el(
    "section",
    { class: "section hero", id: "hero" },
    el(
      "div",
      { class: "hero-inner" },
      el("div", { class: "hero-kicker" }, c.hero.kicker + c.herName),
      el("h1", { class: "hero-title" }, c.hero.title),
      el("p", { class: "hero-sub" }, c.hero.subtitle)
    ),
    el("div", { class: "hero-hint" }, c.hero.scrollHint)
  );
  return { id: "hero", label: "घर", el: sec };
}
