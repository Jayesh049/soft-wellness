import { el } from "../util";
import type { Content } from "../content";

interface Sec { id: string; label: string; el: HTMLElement; activate?: () => void; }

const DAY = 86400000;

export function createCountdown(c: Content): Sec {
  const row = el("div", { class: "count-row" });
  const sec = el(
    "section",
    { class: "section", id: "countdown" },
    el("h2", { class: "section-title" }, c.countdown.title),
    row
  );

  // days together
  const since = new Date(c.countdown.togetherSince).getTime();
  const daysNum = el("div", { class: "count-num" }, "—");
  if (!Number.isNaN(since)) {
    const days = Math.max(0, Math.floor((Date.now() - since) / DAY));
    daysNum.textContent = days.toLocaleString("hi-IN");
  }
  row.appendChild(
    el("div", { class: "count-box" }, daysNum, el("div", { class: "count-label" }, c.countdown.togetherLabel))
  );

  // optional countdown to a special date
  let timer: number | null = null;
  if (c.countdown.specialDate) {
    const target = new Date(c.countdown.specialDate).getTime();
    if (!Number.isNaN(target)) {
      const dd = el("span", {}, "0");
      const hh = el("span", {}, "0");
      const mm = el("span", {}, "0");
      const ss = el("span", {}, "0");
      const mini = el(
        "div",
        { class: "count-mini count-num", style: { fontSize: "26px" } },
        dd, el("small", {}, "दिन "), hh, el("small", {}, "घं "), mm, el("small", {}, "मि "), ss, el("small", {}, "से")
      );
      row.appendChild(
        el("div", { class: "count-box" }, mini, el("div", { class: "count-label" }, c.countdown.specialLabel))
      );
      const tick = () => {
        let diff = Math.max(0, target - Date.now());
        const d = Math.floor(diff / DAY); diff -= d * DAY;
        const h = Math.floor(diff / 3600000); diff -= h * 3600000;
        const m = Math.floor(diff / 60000); diff -= m * 60000;
        const s = Math.floor(diff / 1000);
        dd.textContent = String(d); hh.textContent = String(h);
        mm.textContent = String(m); ss.textContent = String(s);
      };
      tick();
      timer = window.setInterval(tick, 1000);
    }
  }

  return { id: "countdown", label: "सफ़र", el: sec, activate: () => timer };
}
