import { el } from "../util";
import type { Content } from "../content";

interface Sec { id: string; label: string; el: HTMLElement; activate?: () => void; }

export function createLetter(c: Content): Sec {
  const card = el(
    "div",
    { class: "letter-card" },
    ...c.letter.paragraphs.map((p) => el("p", { class: "letter-p" }, p)),
    el("div", { class: "letter-sign" }, c.yourSignoff)
  );
  const sec = el(
    "section",
    { class: "section", id: "letter" },
    el("h2", { class: "section-title" }, c.letter.title),
    card
  );
  return { id: "letter", label: "खत", el: sec };
}
