import { el } from "../util";
import type { Content } from "../content";

interface Sec { id: string; label: string; el: HTMLElement; activate?: () => void; }

export function createReasons(c: Content): Sec {
  const grid = el(
    "div",
    { class: "reasons-grid" },
    ...c.reasons.cards.map((card) => {
      const flip = el(
        "div",
        { class: "flip" },
        el(
          "div",
          { class: "flip-inner" },
          el(
            "div",
            { class: "flip-face flip-front" },
            el("span", {}, card.front),
            el("span", { class: "flip-hint" }, "छुओ ↻")
          ),
          el("div", { class: "flip-face flip-back" }, card.back)
        )
      );
      flip.addEventListener("click", () => flip.classList.toggle("flipped"));
      return flip;
    })
  );
  const sec = el(
    "section",
    { class: "section", id: "reasons" },
    el("h2", { class: "section-title" }, c.reasons.title),
    grid
  );
  return { id: "reasons", label: "वजहें", el: sec };
}
