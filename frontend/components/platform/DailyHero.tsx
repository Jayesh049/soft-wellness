"use client";

/**
 * Stable hero layout. The words, labels, and picture theme come from
 * getDailyHero for the local calendar day, so a refresh on the same day
 * shows the same hero.
 */
import { useEffect, useState } from "react";
import { GardenRiverArt } from "./GardenRiverArt";
import {
  firstName,
  getDailyHero,
  greetingForHour,
  type DailyHeroConfig,
  type DailyHeroIntent,
} from "../../lib/daily-heroes";

const SWAP_MS = 900;

function dateLabel(now: Date) {
  return now
    .toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
    .toUpperCase();
}

function signalCopy(hydrated: boolean, count: number) {
  if (!hydrated) return "Checking your list";
  if (count === 0) return "Nothing waiting on your list";
  if (count === 1) return "1 item on your list";
  return `${count} items on your list`;
}

export function DailyHero({
  userName,
  botanicalSrc,
  signalCount,
  hydrated,
  onIntent,
  allowIntent,
}: {
  userName: string;
  botanicalSrc: string;
  signalCount: number;
  hydrated: boolean;
  onIntent: (intent: DailyHeroIntent) => void;
  /** Hide the secondary action when its destination is not available. Default: all allowed. */
  allowIntent?: (intent: DailyHeroIntent) => boolean;
}) {
  const [hero, setHero] = useState<DailyHeroConfig>(() => getDailyHero());
  const [leaving, setLeaving] = useState(false);
  const [entered, setEntered] = useState(false);
  const name = firstName(userName);
  const greeting = greetingForHour(new Date().getHours());

  useEffect(() => {
    const frame = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    let swapTimer = 0;
    let swapping = false;
    const heroId = { current: hero.id };
    const tick = () => {
      const next = getDailyHero();
      if (next.id === heroId.current || swapping) return;
      swapping = true;
      setLeaving(true);
      swapTimer = window.setTimeout(() => {
        heroId.current = next.id;
        setHero(next);
        setLeaving(false);
        swapping = false;
      }, SWAP_MS);
    };
    const id = window.setInterval(tick, 60_000);
    return () => {
      window.clearInterval(id);
      window.clearTimeout(swapTimer);
    };
  }, [hero.id]);

  return (
    <section
      className={`sw-garden-story sw-daily-hero${entered ? " is-in" : ""}${leaving ? " is-leaving" : ""}`}
      data-hero={hero.id}
      aria-label="Today"
    >
      <div className="sw-garden-copy sw-dh-copy">
        <p className="sw-dh-kicker">Today · {dateLabel(new Date())}</p>
        <h2 className="sw-dh-greet">
          {greeting}
          {name ? `, ${name}` : ""}.
        </h2>
        <p className="sw-dh-headline">{hero.headline}</p>
        <p className="sw-dh-desc">{hero.description}</p>
        <div className="sw-dh-actions">
          <button type="button" className="sw-dh-primary" onClick={() => onIntent(hero.primaryIntent)}>
            {hero.primaryLabel}
            <span aria-hidden> →</span>
          </button>
          {!allowIntent || allowIntent(hero.secondaryIntent) ? (
            <button type="button" className="sw-dh-secondary" onClick={() => onIntent(hero.secondaryIntent)}>
              {hero.secondaryLabel}
            </button>
          ) : null}
        </div>
        <button type="button" className="sw-dh-signal" onClick={() => onIntent("reminders")}>
          <span className="sw-dh-signal-k">Today's signal</span>
          <strong>{signalCopy(hydrated, signalCount)}</strong>
          <span className="sw-dh-signal-go">Open your list →</span>
        </button>
      </div>

      <div className="sw-dh-art" key={hero.id}>
        {hero.visualTheme === "botanical" ? (
          <GardenRiverArt src={botanicalSrc} />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="sw-garden-branch" src={hero.asset} alt="" />
        )}
      </div>
    </section>
  );
}
