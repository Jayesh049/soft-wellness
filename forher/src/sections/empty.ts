import { el } from "../util";

interface Sec { id: string; label: string; el: HTMLElement; activate?: () => void; }

// Shown only when no photos have been added yet — a gentle nudge, not an error.
export function createEmptyNotice(): Sec {
  const sec = el(
    "section",
    { class: "section", id: "photos" },
    el("h2", { class: "section-title" }, "उसकी तस्वीरें यहाँ आएँगी ✨"),
    el(
      "p",
      { class: "empty-note" },
      "अभी कोई तस्वीर नहीं मिली। ",
      el("code", {}, "forher/photos/"),
      " फ़ोल्डर में ~100 तस्वीरें डालो — फिर वही तस्वीरें एक दिल, एक चेहरा, और एक यादों की फ़िल्म बन जाएँगी।"
    ),
    el(
      "p",
      { class: "empty-note", style: { marginTop: "14px", opacity: "0.8" } },
      "बिना असली तस्वीरों के झलक देखने के लिए: ",
      el("code", {}, "npm run demo-photos")
    )
  );
  return { id: "photos", label: "तस्वीरें", el: sec };
}
