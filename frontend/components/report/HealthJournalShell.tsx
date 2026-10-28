"use client";

/**
 * Health Journal chrome: sidebar, page header and footer. The section body
 * comes from children (separate routes under /report/results/[section]).
 *
 * On phones and tablets the sidebar is a drawer opened from a top bar, so a
 * section starts at the top of the screen. A content-area loader shows only
 * while the next section is still loading.
 *
 * "Download Report" prints the whole journal: it mounts every section, one
 * after another, in a print-only container and opens the print dialog. The
 * browser's own print (Ctrl+P) still prints the section on screen.
 */
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { JournalHeader, LeafMark, PrintAllContext, formatJournalDate, type NavId } from "./journal/shared";
import { HjModuleLoader } from "./journal/HjModuleLoader";
import { HealthJournalSection } from "./HealthJournalSection";
import { HJ_CHILD_PLAN_SUB, HJ_HEADINGS, HJ_NAME, HJ_NAV, hjPath, isHjSection } from "../../lib/health-journal-nav";
import { childActivityGuide } from "./journal/child-activity";
import { isSignedInHint } from "../../lib/platform-client";
import { JOURNAL_SECTION_LOADER_DELAY_MS } from "../../lib/min-loader";
import { useModalA11y } from "../../lib/use-modal-a11y";
import { HealthJournalProvider, useHealthJournal } from "../../lib/use-health-journal-session";
import { AvatarLeaf, LeafLogo, useDailyBotany } from "../platform/botany/LeafProps";

/**
 * Time for the print view's sections to load what they fetch (passages, the
 * practice library, the journal list) before the print dialog opens.
 */
const PRINT_SETTLE_MS = 1500;

/** Widths where the nav is a drawer (the 900px rule in health-journal.css). */
const DRAWER_QUERY = "(max-width: 900px)";

/** Sections that draw their own page header; the shell draws it for the rest. */
const OWN_HEADER: ReadonlySet<NavId> = new Set<NavId>(["overview", "bodymap", "lifestyle"]);

function sectionFromPath(pathname: string): NavId {
  const parts = pathname.split("/").filter(Boolean);
  const idx = parts.indexOf("results");
  const section = idx >= 0 ? parts[idx + 1] : undefined;
  if (section && isHjSection(section)) return section;
  return "overview";
}

/** Lives inside a nav link and reports while that link's navigation is pending. */
function NavPending({ id, onChange }: { id: NavId; onChange: (id: NavId, pending: boolean) => void }) {
  const { pending } = useLinkStatus();
  useEffect(() => {
    onChange(id, pending);
  }, [id, pending, onChange]);
  return null;
}

function JournalChrome({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "";
  const nav = sectionFromPath(pathname);
  const { analyzedAt, profileName, vegOnly, toggleVeg, session } = useHealthJournal();
  const { navSrc } = useDailyBotany();
  const heading = HJ_HEADINGS[nav];
  // A child's plan is the activity for the age, not a day-by-day training plan.
  const subtitle =
    nav === "plan" && childActivityGuide(session?.organReport?.patient ?? null) ? HJ_CHILD_PLAN_SUB : heading.sub;
  // Signed out, the profile link opens sign-in, so it says so (read after mount: it uses browser storage).
  const [signedIn, setSignedIn] = useState(true);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the sign-in hint is in browser storage, read after mount (see above)
  useEffect(() => setSignedIn(isSignedInHint()), []);
  const showVegToggle = nav === "labs" || nav === "nutrition";
  const mainRef = useRef<HTMLElement | null>(null);
  const sidebarRef = useRef<HTMLElement | null>(null);
  const [printingAll, setPrintingAll] = useState(false);
  const requestPrintAll = useCallback(() => setPrintingAll(true), []);

  // Phone and tablet nav drawer: focus moves in, Tab stays in, Escape closes, focus returns.
  const [navOpen, setNavOpen] = useState(false);
  const closeNav = useCallback(() => setNavOpen(false), []);
  useModalA11y(navOpen, closeNav, sidebarRef);

  // A drawer left open while the window grows to desktop width closes itself.
  useEffect(() => {
    if (!navOpen) return;
    const query = window.matchMedia(DRAWER_QUERY);
    const onChange = () => {
      if (!query.matches) setNavOpen(false);
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [navOpen]);

  // The section loader: only while a clicked section is still loading, and
  // only once that has taken JOURNAL_SECTION_LOADER_DELAY_MS.
  const pendingSeq = useRef(0);
  const [pending, setPending] = useState<{ id: NavId; seq: number } | null>(null);
  const [slowSeq, setSlowSeq] = useState(0);
  const onNavPending = useCallback((id: NavId, isPending: boolean) => {
    if (isPending) {
      pendingSeq.current += 1;
      setPending({ id, seq: pendingSeq.current });
    } else {
      setPending((cur) => (cur?.id === id ? null : cur));
    }
  }, []);
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => setSlowSeq(pending.seq), JOURNAL_SECTION_LOADER_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [pending]);
  const sectionLoading = pending !== null && pending.id !== nav && slowSeq === pending.seq;

  // Mount every section, give them a moment to load, print, then unmount.
  useEffect(() => {
    if (!printingAll) return;
    const done = () => setPrintingAll(false);
    window.addEventListener("afterprint", done);
    const timer = window.setTimeout(() => window.print(), PRINT_SETTLE_MS);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("afterprint", done);
    };
  }, [printingAll]);

  // `.hj-main` is the scroll container (not the window), and this layout stays
  // mounted across section routes, so Next's scroll restoration can't reach it
  // and the previous section's scroll position carries over. Reset it per section.
  // On phones and tablets the page itself scrolls (the drawer layout), so reset
  // the window too; otherwise a section opened from the drawer starts below its title.
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0, left: 0 });
    if (window.matchMedia(DRAWER_QUERY).matches) window.scrollTo({ top: 0, left: 0 });
  }, [nav]);

  const chrome = (
    <div className={`hj-root${printingAll ? " hj-printing-all" : ""}`} data-nav-open={navOpen ? "" : undefined}>
      <a className="hj-skip" href="#hj-content">
        Skip to content
      </a>

      <div className="hj-mobilebar">
        <button
          type="button"
          className="hj-menu-btn"
          aria-label="Open the journal menu"
          aria-expanded={navOpen}
          aria-controls="hj-sidebar"
          onClick={() => setNavOpen(true)}
        >
          <i className="ti ti-menu-2" aria-hidden />
        </button>
        <p className="hj-mobilebar-title">
          <span>{HJ_NAME}</span>
          <strong>{heading.title}</strong>
        </p>
      </div>

      <aside
        className="hj-sidebar"
        id="hj-sidebar"
        ref={sidebarRef}
        role={navOpen ? "dialog" : undefined}
        aria-modal={navOpen ? true : undefined}
        aria-label={navOpen ? "Journal menu" : undefined}
      >
        <button type="button" className="hj-sidebar-close" aria-label="Close the journal menu" onClick={closeNav}>
          <i className="ti ti-x" aria-hidden />
        </button>

        <div className="hj-brand hj-brand-stack">
          <LeafLogo size={30} />
          <strong>Soft Wellness</strong>
        </div>

        <nav className="hj-nav" aria-label="Journal sections">
          {HJ_NAV.map((item) => {
            const on = nav === item.id;
            return (
              <Link
                key={item.id}
                href={hjPath(item.id)}
                className={`hj-nav-item${on ? " active" : ""}`}
                aria-current={on ? "page" : undefined}
                prefetch
                onClick={closeNav}
              >
                <i className={`ti ${item.icon}`} aria-hidden />
                <span className="hj-nav-label">{item.label}</span>
                {on ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={navSrc} alt="" className="hj-nav-sprig" aria-hidden draggable={false} />
                ) : null}
                <NavPending id={item.id} onChange={onNavPending} />
              </Link>
            );
          })}
        </nav>

        <div className="hj-side-widgets">
          <p className="hj-daily">
            <span>Daily reminder</span>
            Note questions for your doctor as they come up.
          </p>
        </div>

        <Link href="/platform/profile" className="hj-profile hj-profile-soft" prefetch={false} onClick={closeNav}>
          <span className="hj-avatar hj-avatar-leaf" aria-hidden>
            <AvatarLeaf size={22} />
          </span>
          <span className="hj-profile-text">
            <strong>{profileName}</strong>
            <em>{signedIn ? "View profile" : "Sign in"}</em>
          </span>
        </Link>
      </aside>

      <div className="hj-scrim" aria-hidden onClick={closeNav} />

      <main className="hj-main" data-section={nav} ref={mainRef} id="hj-content" tabIndex={-1}>
        {!OWN_HEADER.has(nav) ? (
          <JournalHeader
            key={nav}
            title={heading.title}
            subtitle={subtitle}
            analyzedAt={analyzedAt}
            actions={
              showVegToggle ? (
                <button
                  type="button"
                  className={`hj-veg-toggle${vegOnly ? " on" : ""}`}
                  aria-pressed={vegOnly}
                  onClick={toggleVeg}
                  title="Show only vegetarian foods"
                >
                  <i className="ti ti-leaf" aria-hidden />
                  Veg only
                </button>
              ) : null
            }
          />
        ) : null}

        <div className="hj-main-body" aria-busy={sectionLoading || undefined}>
          <div className="hj-section-stage">{children}</div>
          {sectionLoading && pending ? (
            <HjModuleLoader fill label={`Opening ${HJ_HEADINGS[pending.id].title.toLowerCase()}`} />
          ) : null}
        </div>

        <div className="hj-footer" id="hj-footer">
          <div className="hj-quote-bar">
            <LeafMark className="hj-quote-leaf" />
            <p>Wellness is a journey, not a race. Small, consistent steps make a big difference.</p>
            <i className="ti ti-heart hj-heart" aria-hidden />
          </div>
        </div>

        <p className="hj-disclaimer">
          Educational support only, not a diagnosis.{" "}
          <Link href="/report" className="hj-linkish">
            Analyze another report
          </Link>
        </p>
      </main>

      {printingAll ? (
        <div className="hj-print-all" data-testid="hj-print-all">
          <header className="hj-print-cover">
            <h1>{HJ_NAME}</h1>
            <p>
              Report analyzed {formatJournalDate(analyzedAt)}
              {session.filename ? ` · ${session.filename}` : ""}
            </p>
            <p>Educational support only, not a diagnosis.</p>
          </header>
          {HJ_NAV.map((item) => (
            <section key={item.id} className="hj-print-section" data-section={item.id}>
              <h2 className="hj-print-title">{HJ_HEADINGS[item.id].title}</h2>
              <HealthJournalSection section={item.id} />
            </section>
          ))}
        </div>
      ) : null}
    </div>
  );

  return <PrintAllContext.Provider value={requestPrintAll}>{chrome}</PrintAllContext.Provider>;
}

export function HealthJournalShell({ children }: { children: ReactNode }) {
  return (
    <HealthJournalProvider>
      <JournalChrome>{children}</JournalChrome>
    </HealthJournalProvider>
  );
}
