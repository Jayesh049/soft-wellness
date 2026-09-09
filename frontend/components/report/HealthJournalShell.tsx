"use client";

/**
 * My Health Journal chrome — sidebar + header. Section body comes from children
 * (separate routes under /report/results/[section]).
 */
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { LeafMark, type NavId } from "./journal/shared";
import { HjModuleLoader } from "./journal/HjModuleLoader";
import { HJ_HEADINGS, HJ_NAV, hjPath, isHjSection } from "../../lib/health-journal-nav";
import { ROUTE_LOADER_MIN_MS, waitAtLeast } from "../../lib/min-loader";
import { HealthJournalProvider, useHealthJournal } from "../../lib/use-health-journal-session";
import { AvatarLeaf, LeafLogo, useDailyBotany } from "../platform/botany/LeafProps";

function formatUpdated(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  } catch {
    return "—";
  }
}

function sectionFromPath(pathname: string): NavId {
  const parts = pathname.split("/").filter(Boolean);
  const idx = parts.indexOf("results");
  const section = idx >= 0 ? parts[idx + 1] : undefined;
  if (section && isHjSection(section)) return section;
  return "overview";
}

function JournalChrome({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname() ?? "";
  const nav = sectionFromPath(pathname);
  const { analyzedAt, profileName, vegOnly, toggleVeg } = useHealthJournal();
  const { navSrc } = useDailyBotany();
  const heading = HJ_HEADINGS[nav];
  const showVegToggle = nav === "labs" || nav === "nutrition";
  const mainRef = useRef<HTMLElement | null>(null);
  const [sectionPulse, setSectionPulse] = useState(true);

  // `.hj-main` is the scroll container (not the window), and this layout stays
  // mounted across section routes — so Next's scroll restoration can't reach it
  // and the previous section's scroll position carries over. Reset it per section.
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0, left: 0 });
  }, [nav]);

  // Calm Still Water beat on every module switch (sidebar stays put).
  useEffect(() => {
    let cancelled = false;
    const started = Date.now();
    setSectionPulse(true);
    void (async () => {
      await waitAtLeast(started, ROUTE_LOADER_MIN_MS);
      if (!cancelled) setSectionPulse(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [nav]);

  return (
    <div className="hj-root">
      <aside className="hj-sidebar">
        <div className="hj-brand hj-brand-stack">
          <LeafLogo size={44} />
          <strong>Soft Wellness</strong>
        </div>

        <nav className="hj-nav" aria-label="Journal">
          {HJ_NAV.map((item) => {
            const on = nav === item.id;
            return (
              <Link
                key={item.id}
                href={hjPath(item.id)}
                className={`hj-nav-item${on ? " active" : ""}`}
                prefetch
              >
                <i className={`ti ${item.icon}`} aria-hidden />
                {item.label}
                {on ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={navSrc} alt="" className="hj-nav-sprig" aria-hidden draggable={false} />
                ) : null}
              </Link>
            );
          })}
        </nav>

        <div className="hj-side-widgets">
          <div className="hj-side-quote">
            <p>Small steps today, lasting wellness tomorrow.</p>
            <LeafMark className="hj-side-quote-leaf" />
          </div>
          <p className="hj-daily">
            <span>Daily reminder</span>
            You&apos;re doing better than you think.
          </p>
        </div>

        <button type="button" className="hj-profile hj-profile-soft" onClick={() => router.push("/platform/profile")}>
          <span className="hj-avatar hj-avatar-leaf" aria-hidden>
            <AvatarLeaf size={22} />
          </span>
          <span className="hj-profile-text">
            <strong>{profileName}</strong>
            <em>View profile</em>
          </span>
        </button>
      </aside>

      <main className="hj-main" data-section={nav} ref={mainRef}>
        {nav !== "overview" && nav !== "bodymap" && nav !== "lifestyle" ? (
          <div className="hj-top">
            <div>
              <h1 id="hj-labs">
                <LeafMark className="hj-title-leaf" />
                {heading.title}
              </h1>
              <p className="hj-sub">{heading.sub}</p>
            </div>
            <div className="hj-top-actions">
              {showVegToggle ? (
                <button
                  type="button"
                  className={`hj-veg-toggle${vegOnly ? " on" : ""}`}
                  aria-pressed={vegOnly}
                  onClick={toggleVeg}
                  title="Show only vegetarian foods"
                >
                  🌱 Veg only
                </button>
              ) : null}
              <button type="button" className="hj-download" onClick={() => window.print()}>
                <i className="ti ti-download" aria-hidden />
                Download Report
              </button>
              <span className="hj-updated">Last updated: {formatUpdated(analyzedAt)}</span>
            </div>
          </div>
        ) : null}

        <div className="hj-main-body">
          {children}
          {sectionPulse ? <HjModuleLoader fill label={heading.title} /> : null}
        </div>

        <div className="hj-footer" id="hj-footer">
          <div className="hj-quote-bar">
            <LeafMark className="hj-quote-leaf" />
            <p>Healing is a journey, not a race. Small, consistent steps make a big difference.</p>
            <span className="hj-heart" aria-hidden>
              ♡
            </span>
          </div>
        </div>

        <p className="hj-disclaimer">
          Educational support only — not a diagnosis.{" "}
          <button type="button" className="hj-linkish" onClick={() => router.push("/report")}>
            Analyze another report
          </button>
        </p>
      </main>
    </div>
  );
}

export function HealthJournalShell({ children }: { children: ReactNode }) {
  return (
    <HealthJournalProvider>
      <JournalChrome>{children}</JournalChrome>
    </HealthJournalProvider>
  );
}
