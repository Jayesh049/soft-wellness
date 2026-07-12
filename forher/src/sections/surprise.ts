import { el } from "../util";
import type { Content } from "../content";

interface Sec { id: string; label: string; el: HTMLElement; activate?: () => void; }

export function createSurprise(c: Content): Sec {
  const reveal = el(
    "div",
    { class: "surprise-reveal" },
    ...c.surprise.lines.map((line, i) =>
      el("p", { class: "surprise-line", style: { animationDelay: `${i * 0.5}s` } }, line)
    )
  );

  const btn = el("button", { class: "surprise-btn" }, c.surprise.button) as HTMLButtonElement;
  btn.addEventListener("click", () => {
    btn.style.display = "none";
    reveal.classList.add("show");
    burst();
  });

  const sec = el(
    "section",
    { class: "section", id: "surprise" },
    btn,
    reveal
  );

  function burst() {
    const emojis = ["❤", "💖", "💗", "✨", "💝"];
    for (let i = 0; i < 40; i++) {
      const h = el("div", { class: "burst-heart" }, emojis[i % emojis.length]) as HTMLDivElement;
      h.style.left = `${Math.random() * 100}vw`;
      h.style.bottom = `${Math.random() * 20}vh`;
      h.style.fontSize = `${16 + Math.random() * 26}px`;
      h.style.animationDelay = `${Math.random() * 0.8}s`;
      document.body.appendChild(h);
      window.setTimeout(() => h.remove(), 3400);
    }
  }

  return { id: "surprise", label: "सरप्राइज़", el: sec };
}
