import "./styles.css";
import { content, photos } from "./content";
import { mountStarfield } from "./starfield";
import { setupAudio } from "./audio";
import { setupNav } from "./nav";
import { createHero } from "./sections/hero";
import { createHeart } from "./heart";
import { createMosaic } from "./mosaic";
import { createReel } from "./reel";
import { createEmptyNotice } from "./sections/empty";
import { createLetter } from "./sections/letter";
import { createReasons } from "./sections/reasons";
import { createCountdown } from "./sections/countdown";
import { createSurprise } from "./sections/surprise";

interface Sec { id: string; label: string; el: HTMLElement; activate?: () => void; }

const app = document.getElementById("app")!;
mountStarfield();

const audio = setupAudio(content.music.file);

const secs: Sec[] = [];
const add = (s: Sec) => { secs.push(s); app.appendChild(s.el); };

add(createHero(content));

if (photos.length > 0) {
  add(createHeart(content, photos));
  add(createMosaic(content, photos));
  add(createReel(content, photos));
} else {
  add(createEmptyNotice());
}

add(createLetter(content));
add(createReasons(content));
if (content.countdown.enabled) add(createCountdown(content));
add(createSurprise(content));

setupNav(secs.map(({ id, label, el }) => ({ id, label, el })), audio);

// reveal + lazily trigger each section's animation as it scrolls into view
const io = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.classList.add("in");
      const s = secs.find((x) => x.el === e.target);
      if (s?.activate) { s.activate(); s.activate = undefined; }
    }
  },
  { threshold: 0.35 }
);
secs.forEach((s) => io.observe(s.el));

// hero is in view immediately
secs[0]?.el.classList.add("in");
