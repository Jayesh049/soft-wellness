"use client";

/**
 * The three navigation layouts for the Doctors & Patients area.
 *   Nordic Morning — one quiet top bar, content in a centred column.
 *   Deep Harbor    — a menu rail; each section draws its own list and detail panes
 *                    and puts <PtBar> (crumbs, view switch, notifications) on top of its detail pane.
 *   Sage Journal   — a white sidebar with a daily line, plus a top bar of actions.
 * The shell owns navigation, notifications, the role view switch and the theme switch;
 * sections own their content.
 */
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { PtIcon, type PtIconName } from "./PtIcon";
import { PT_THEMES, usePtTheme, type PtThemeId } from "./theme";
import { greetingName } from "./format";
import { useModalA11y } from "../../../lib/use-modal-a11y";
import { useDailyBreathQuote } from "../botany/LeafProps";

export type PtRole = "doctor" | "patient";

export type PtNavKey =
  | "dashboard"
  | "consult"
  | "doctors"
  | "messages"
  | "billing"
  | "reminders"
  | "settings"
  | "profile"
  | "records"
  | "earnings"
  | "board";

export type PtNavItem = {
  key: PtNavKey;
  label: string;
  icon: PtIconName;
  /** Small count after the label (unread messages, invoices due). */
  count?: number;
  countLabel?: string;
  /** "warn" paints the count in the money colour. */
  countTone?: "warn";
};

export type PtNotif = {
  id: string;
  title: string;
  body?: string | null;
  read: boolean;
  createdAt: string;
};

export type PtNotifProps = {
  unread: number;
  items: PtNotif[];
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onReadAll: () => void;
  onItem: (n: PtNotif) => void;
};

type Chrome = {
  notif: PtNotifProps;
  role: PtRole;
  accountRole: PtRole | null;
  showRoleSwitch: boolean;
  onSwitchRole: (r: PtRole) => void;
};

const ChromeContext = createContext<Chrome | null>(null);

/* ════════════════════════ shared pieces ════════════════════════ */

function timeAgo(iso: string): string {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return "";
  const diff = Date.now() - t;
  const m = Math.round(diff / 60000);
  if (m < 1) return "Just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d === 1) return "Yesterday";
  if (d < 7) return `${d} days ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** Bell + popover list of notifications. */
export function PtBell({ notif }: { notif: PtNotifProps }) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const panelId = useId();
  const { open, onClose } = notif;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const label = notif.unread > 0 ? `Notifications, ${notif.unread} unread` : "Notifications";
  return (
    <div className="pt-bell" ref={wrapRef}>
      <button
        type="button"
        className="pt-iconbtn"
        aria-label={label}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={notif.onToggle}
      >
        <PtIcon name="bell" size={19} />
        {notif.unread > 0 ? <span className="pt-iconbtn__dot" aria-hidden /> : null}
      </button>
      <div className="pt-pop pt-notifs" id={panelId} role="dialog" aria-label="Notifications" hidden={!open}>
        <div className="pt-pop__head">
          <strong>Notifications</strong>
          {notif.unread > 0 ? (
            <button type="button" className="pt-link" onClick={notif.onReadAll}>
              Mark all read
            </button>
          ) : null}
        </div>
        {notif.items.length === 0 ? (
          <p className="pt-pop__empty">Nothing new. Visit and billing updates will show here.</p>
        ) : (
          <ul className="pt-notifs__list">
            {notif.items.slice(0, 12).map((n) => (
              <li key={n.id}>
                <button type="button" className={`pt-notif${n.read ? "" : " is-unread"}`} onClick={() => notif.onItem(n)}>
                  <span className="pt-notif__dot" aria-hidden />
                  <span className="pt-notif__text">
                    <strong>{n.title}</strong>
                    {n.body ? <span>{n.body}</span> : null}
                    <time dateTime={n.createdAt}>{timeAgo(n.createdAt)}</time>
                  </span>
                  {!n.read ? <span className="pt-sr">, unread</span> : null}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Patient / Doctor view switch. Accounts are tied to one role, so the other side explains itself. */
export function PtRoleSwitch({
  role,
  accountRole,
  onSwitchRole,
  compact = false,
}: {
  role: PtRole;
  accountRole: PtRole | null;
  onSwitchRole: (r: PtRole) => void;
  compact?: boolean;
}) {
  const btn = (r: PtRole, label: string, icon: PtIconName) => (
    <button
      type="button"
      aria-pressed={role === r}
      onClick={() => onSwitchRole(r)}
      title={accountRole && accountRole !== r ? `Your account is a ${accountRole} account` : undefined}
    >
      <PtIcon name={icon} size={15} />
      {compact ? <span className="pt-sr">{label}</span> : label}
    </button>
  );
  return (
    <div className="pt-seg pt-roleswitch" role="group" aria-label="View as">
      {btn("patient", "Patient", "user")}
      {btn("doctor", "Doctor", "stethoscope")}
    </div>
  );
}

/** The three-way theme switch. `swatches` for top bars, `segmented` for the Harbor rail. */
export function PtThemeSwitch({ variant = "swatches" }: { variant?: "swatches" | "segmented" }) {
  const { theme, setTheme } = usePtTheme();
  const groupLabel = "Theme";
  if (variant === "segmented") {
    return (
      <div className="pt-themeseg" role="radiogroup" aria-label={groupLabel}>
        {PT_THEMES.map((t) => (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={theme === t.id}
            onClick={() => setTheme(t.id)}
            title={t.label}
          >
            <Swatch id={t.id} />
            <span>{t.short}</span>
          </button>
        ))}
      </div>
    );
  }
  return (
    <div className="pt-themeswatches" role="radiogroup" aria-label={groupLabel}>
      {PT_THEMES.map((t) => (
        <button
          key={t.id}
          type="button"
          role="radio"
          aria-checked={theme === t.id}
          aria-label={t.label}
          title={t.label}
          onClick={() => setTheme(t.id)}
        >
          <Swatch id={t.id} />
        </button>
      ))}
    </div>
  );
}

export function Swatch({ id, size = 22 }: { id: PtThemeId; size?: number }) {
  const t = PT_THEMES.find((x) => x.id === id)!;
  const [bg, ink, accent] = t.swatches;
  // Ground on the upper-left, accent on the lower-right, a fine ink ring around both.
  return (
    <svg width={size} height={size} viewBox="0 0 22 22" aria-hidden className="pt-swatch">
      <circle cx="11" cy="11" r="10" fill={bg} />
      <path d="M18.07 3.93 A10 10 0 0 1 3.93 18.07 Z" fill={accent} />
      <circle cx="11" cy="11" r="10" fill="none" stroke={ink} strokeOpacity="0.28" />
    </svg>
  );
}

/** Crumbs + view switch + notifications for the top of a Deep Harbor detail pane. */
export function PtBar({ crumbs, actions }: { crumbs: string[]; actions?: ReactNode }) {
  const chrome = useContext(ChromeContext);
  return (
    <div className="pth-bar">
      <nav aria-label="Breadcrumb">
        <ol className="pth-crumbs">
          {crumbs.map((c, i) => (
            <li key={`${c}-${i}`}>{i === crumbs.length - 1 ? <span aria-current="page">{c}</span> : <span>{c}</span>}</li>
          ))}
        </ol>
      </nav>
      <div className="pth-bar__right">
        {actions}
        {chrome?.showRoleSwitch ? (
          <PtRoleSwitch role={chrome.role} accountRole={chrome.accountRole} onSwitchRole={chrome.onSwitchRole} />
        ) : null}
        {chrome ? <PtBell notif={chrome.notif} /> : null}
      </div>
    </div>
  );
}

/* ════════════════════════ brand marks ════════════════════════ */

function NordicBrand({ onHome }: { onHome: () => void }) {
  return (
    <button type="button" className="ptn-brand" onClick={onHome} aria-label="Agents Assemble, home">
      agents<span>.</span>assemble
    </button>
  );
}

function HarborBrand({ sub, onHome }: { sub: string; onHome: () => void }) {
  return (
    <button type="button" className="pth-brand" onClick={onHome} aria-label={`Agents Assemble, ${sub}, home`}>
      <span className="pth-brand__mark">
        <PtIcon name="pulse" size={18} strokeWidth={2.2} />
      </span>
      <span className="pth-brand__text">
        <strong>Agents Assemble</strong>
        <small>{sub}</small>
      </span>
    </button>
  );
}

function SageBrand({ onHome }: { onHome: () => void }) {
  return (
    <button type="button" className="pts-brand" onClick={onHome} aria-label="Soft Wellness by Agents Assemble, home">
      <span className="pts-brand__mark">
        <PtIcon name="leaf" size={26} strokeWidth={1.5} />
      </span>
      <span className="pts-brand__name">Soft Wellness</span>
      <span className="pts-brand__sub">by Agents Assemble</span>
    </button>
  );
}

/* ════════════════════════ the shell ════════════════════════ */

export type PtShellProps = {
  user: { name: string; initials: string };
  role: PtRole;
  accountRole: PtRole | null;
  nav: PtNavItem[];
  /** Account items (Harbor/Sage show these under "Account"). */
  accountNav: PtNavItem[];
  active: PtNavKey;
  /** Area name, e.g. "Doctors & Patients". */
  areaLabel: string;
  onNav: (k: PtNavKey) => void;
  onProfile: () => void;
  onLogout: () => void;
  onOpenHub: () => void;
  showRoleSwitch: boolean;
  onSwitchRole: (r: PtRole) => void;
  notif: PtNotifProps;
  children: ReactNode;
};

export function PtShell(props: PtShellProps) {
  const { theme } = usePtTheme();
  const chrome: Chrome = {
    notif: props.notif,
    role: props.role,
    accountRole: props.accountRole,
    showRoleSwitch: props.showRoleSwitch,
    onSwitchRole: props.onSwitchRole,
  };
  return (
    <ChromeContext.Provider value={chrome}>
      {theme === "harbor" ? <HarborShell {...props} /> : theme === "sage" ? <SageShell {...props} /> : <NordicShell {...props} />}
    </ChromeContext.Provider>
  );
}

function NavCount({ item }: { item: PtNavItem }) {
  if (!item.count) return null;
  return (
    <span className={`pt-navcount${item.countTone === "warn" ? " pt-navcount--warn" : ""}`}>
      <span aria-hidden>{item.count > 99 ? "99+" : item.count}</span>
      <span className="pt-sr">, {item.countLabel || `${item.count} new`}</span>
    </span>
  );
}

/* ── Nordic Morning ─────────────────────────────────────────── */
function NordicShell(p: PtShellProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const menuId = useId();
  const closeSheet = useCallback(() => setSheetOpen(false), []);
  useModalA11y(sheetOpen, closeSheet, sheetRef);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const go = (k: PtNavKey) => {
    setMenuOpen(false);
    setSheetOpen(false);
    p.onNav(k);
  };

  return (
    <div className="ptn">
      <nav className="pt-skipnav" aria-label="Skip link">
        <a className="pt-skip" href="#pt-main">
          Skip to content
        </a>
      </nav>
      <header className="ptn-top">
        <div className="ptn-top__in">
          <NordicBrand onHome={() => go("dashboard")} />
          <nav className="ptn-nav" aria-label="Main">
            {p.nav.map((it) => (
              <button
                key={it.key}
                type="button"
                className="ptn-nav__item"
                aria-current={p.active === it.key ? "page" : undefined}
                onClick={() => go(it.key)}
              >
                {it.label}
                <NavCount item={it} />
              </button>
            ))}
          </nav>
          <div className="ptn-right">
            <button type="button" className="ptn-hub" onClick={p.onOpenHub} aria-label="Medical Hub">
              <PtIcon name="sparkle" size={16} />
              <span>Medical Hub</span>
            </button>
            <PtThemeSwitch />
            <PtBell notif={p.notif} />
            <div className="ptn-me" ref={menuRef}>
              <button
                type="button"
                className="ptn-me__btn"
                aria-expanded={menuOpen}
                aria-controls={menuId}
                aria-label={`Account menu, ${p.user.name}`}
                onClick={() => setMenuOpen((o) => !o)}
              >
                {p.user.initials}
              </button>
              <div className="pt-pop ptn-menu" id={menuId} hidden={!menuOpen}>
                <div className="ptn-menu__who">
                  <strong>{p.user.name}</strong>
                  <span>{p.role === "doctor" ? "Doctor" : "Patient"}</span>
                </div>
                <button type="button" className="ptn-menu__item" onClick={() => { setMenuOpen(false); p.onProfile(); }}>
                  <PtIcon name="user" size={17} /> Your profile
                </button>
                {p.accountNav.map((it) => (
                  <button key={it.key} type="button" className="ptn-menu__item" onClick={() => go(it.key)}>
                    <PtIcon name={it.icon} size={17} /> {it.label}
                  </button>
                ))}
                {p.showRoleSwitch ? (
                  <div className="ptn-menu__role">
                    <span>View as</span>
                    <PtRoleSwitch role={p.role} accountRole={p.accountRole} onSwitchRole={p.onSwitchRole} />
                  </div>
                ) : null}
                <button type="button" className="ptn-menu__item" onClick={() => { setMenuOpen(false); p.onLogout(); }}>
                  <PtIcon name="logout" size={17} /> Log out
                </button>
              </div>
            </div>
            <button
              type="button"
              className="pt-iconbtn ptn-burger"
              aria-label="Open menu"
              aria-expanded={sheetOpen}
              onClick={() => setSheetOpen(true)}
            >
              <PtIcon name="menu" size={20} />
            </button>
          </div>
        </div>
      </header>

      <div className="pt-sheet" hidden={!sheetOpen}>
        <button type="button" className="pt-sheet__scrim" aria-label="Close menu" tabIndex={-1} onClick={closeSheet} />
        <div className="pt-sheet__panel" ref={sheetRef} role="dialog" aria-modal="true" aria-label="Menu">
          <div className="pt-sheet__head">
            <NordicBrand onHome={() => go("dashboard")} />
            <button type="button" className="pt-iconbtn" aria-label="Close menu" onClick={closeSheet}>
              <PtIcon name="x" size={20} />
            </button>
          </div>
          <nav className="pt-sheet__nav" aria-label="Main">
            {[...p.nav, ...p.accountNav].map((it) => (
              <button key={it.key} type="button" aria-current={p.active === it.key ? "page" : undefined} onClick={() => go(it.key)}>
                <PtIcon name={it.icon} size={18} />
                {it.label}
                <NavCount item={it} />
              </button>
            ))}
            <button type="button" onClick={() => { closeSheet(); p.onOpenHub(); }}>
              <PtIcon name="sparkle" size={18} /> Medical Hub
            </button>
            <button type="button" onClick={() => { closeSheet(); p.onLogout(); }}>
              <PtIcon name="logout" size={18} /> Log out
            </button>
          </nav>
          {p.showRoleSwitch ? (
            <div className="pt-sheet__row">
              <span>View as</span>
              <PtRoleSwitch role={p.role} accountRole={p.accountRole} onSwitchRole={p.onSwitchRole} />
            </div>
          ) : null}
          <div className="pt-sheet__row">
            <span>Theme</span>
            <PtThemeSwitch />
          </div>
        </div>
      </div>

      <main className="ptn-main" id="pt-main" tabIndex={-1}>
        {p.children}
      </main>
    </div>
  );
}

/* ── Deep Harbor ─────────────────────────────────────────── */
function HarborShell(p: PtShellProps) {
  const item = (it: PtNavItem) => (
    <button
      key={it.key}
      type="button"
      className="pth-nav__item"
      aria-current={p.active === it.key ? "page" : undefined}
      onClick={() => p.onNav(it.key)}
    >
      <PtIcon name={it.icon} size={18} />
      <span className="pth-nav__label">{it.label}</span>
      <NavCount item={it} />
    </button>
  );
  return (
    <div className="pth">
      <nav className="pt-skipnav" aria-label="Skip link">
        <a className="pt-skip" href="#pt-main">
          Skip to content
        </a>
      </nav>
      <aside className="pth-rail" aria-label="Menu">
        <HarborBrand sub={p.areaLabel} onHome={() => p.onNav("dashboard")} />
        <nav className="pth-nav" aria-label="Main">
          {p.nav.map(item)}
        </nav>
        <p className="pth-navlabel" aria-hidden>
          Account
        </p>
        <nav className="pth-nav" aria-label="Account">
          {p.accountNav.map(item)}
          <button type="button" className="pth-nav__item" onClick={p.onLogout}>
            <PtIcon name="logout" size={18} />
            <span className="pth-nav__label">Log out</span>
          </button>
        </nav>
        <div className="pth-rail__foot">
          <div className="pth-theme">
            <span className="pth-theme__label">Theme</span>
            <PtThemeSwitch variant="segmented" />
          </div>
          <div className="pth-hub">
            <strong>
              <PtIcon name="sparkle" size={16} />
              Medical Hub
            </strong>
            <p>Upload a lab report or a scan for an educational AI explanation.</p>
            <button type="button" className="pth-hub__go" onClick={p.onOpenHub}>
              <span className="pth-hub__ico" aria-hidden>
                <PtIcon name="sparkle" size={18} />
              </span>
              <span className="pth-hub__txt">Open Medical Hub</span>
              <PtIcon name="arrowRight" size={14} strokeWidth={2} />
            </button>
          </div>
          <button type="button" className="pth-user" onClick={p.onProfile} aria-label={`Your profile, ${p.user.name}`}>
            <span className="pt-av pt-av--sm pt-av--accent" aria-hidden>
              {p.user.initials}
            </span>
            <span className="pth-user__text">
              <strong>{p.user.name}</strong>
              <small>{p.role === "doctor" ? "Doctor" : "Patient"}</small>
            </span>
          </button>
        </div>
      </aside>
      <main className="pth-stage" id="pt-main" tabIndex={-1}>
        {p.children}
      </main>
    </div>
  );
}

/* ── Sage Journal ─────────────────────────────────────────── */
function SageShell(p: PtShellProps) {
  const quote = useDailyBreathQuote();
  const [drawer, setDrawer] = useState(false);
  const sideRef = useRef<HTMLElement | null>(null);
  const close = useCallback(() => setDrawer(false), []);
  useModalA11y(drawer, close, sideRef);
  const go = (k: PtNavKey) => {
    setDrawer(false);
    p.onNav(k);
  };
  const item = (it: PtNavItem) => (
    <button key={it.key} type="button" className="pts-nav__item" aria-current={p.active === it.key ? "page" : undefined} onClick={() => go(it.key)}>
      <PtIcon name={it.icon} size={19} strokeWidth={1.6} />
      <span>{it.label}</span>
      <NavCount item={it} />
      {p.active === it.key ? <PtIcon name="leaf" size={15} strokeWidth={1.5} className="pts-nav__leaf" /> : null}
    </button>
  );
  return (
    <div className={`pts${drawer ? " is-drawer" : ""}`}>
      <nav className="pt-skipnav" aria-label="Skip link">
        <a className="pt-skip" href="#pt-main">
          Skip to content
        </a>
      </nav>
      <button type="button" className="pts-scrim" aria-label="Close menu" tabIndex={-1} onClick={close} hidden={!drawer} />
      <aside
        className="pts-side"
        ref={sideRef}
        aria-label="Menu"
        {...(drawer ? { role: "dialog", "aria-modal": true } : {})}
      >
        <SageBrand onHome={() => go("dashboard")} />
        <nav className="pts-nav" aria-label="Main">
          {[...p.nav, ...p.accountNav].map(item)}
          <button type="button" className="pts-nav__item" onClick={() => { setDrawer(false); p.onLogout(); }}>
            <PtIcon name="logout" size={19} strokeWidth={1.6} />
            <span>Log out</span>
          </button>
        </nav>
        <figure className="pts-quote">
          <blockquote>
            <p>{quote}</p>
          </blockquote>
          <PtIcon name="sprout" size={20} strokeWidth={1.4} />
        </figure>
      </aside>
      <div className="pts-stage">
        <header className="pts-top">
          <button type="button" className="pt-iconbtn pts-burger" aria-label="Open menu" aria-expanded={drawer} onClick={() => setDrawer(true)}>
            <PtIcon name="menu" size={20} />
          </button>
          <div className="pts-top__right">
            <button type="button" className="pts-hub" onClick={p.onOpenHub} aria-label="Medical Hub">
              <PtIcon name="sparkle" size={16} />
              <span>Medical Hub</span>
            </button>
            {p.showRoleSwitch ? <PtRoleSwitch role={p.role} accountRole={p.accountRole} onSwitchRole={p.onSwitchRole} /> : null}
            <PtThemeSwitch />
            <PtBell notif={p.notif} />
            <button type="button" className="pts-me" onClick={p.onProfile} aria-label={`Your profile, ${p.user.name}`}>
              <span className="pt-av pt-av--sm" aria-hidden>
                {p.user.initials}
              </span>
              <span className="pts-me__text">
                <strong>{greetingName(p.user.name) || p.user.name}</strong>
                <small>{p.role === "doctor" ? "Doctor" : "Patient"}</small>
              </span>
            </button>
          </div>
        </header>
        <main className="pts-main" id="pt-main" tabIndex={-1}>
          {p.children}
        </main>
      </div>
    </div>
  );
}
