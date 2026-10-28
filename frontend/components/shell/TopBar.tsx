"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { SIGN_OUT_FAILED, signOut } from "../../lib/platform-client";
import { Icon } from "../ds/icons";
import { BrandMark } from "../ds/BrandMark";
import { useDismiss } from "../ds/hooks";
import { initials, timeAgo } from "../ds/format";
import { Skeleton } from "../ds/States";
import { LiveDot } from "../ds/Badge";
import type { Crumb } from "./nav";
import type { ActivityItem, SessionUser, SystemHealth } from "./hooks";
import { TopNav } from "./TopNav";
import { PLATFORM_LABEL } from "../../lib/features";

const ACTIVITY_SEEN_KEY = "ds-activity-seen";

function ActivityIcon({ kind }: { kind: ActivityItem["kind"] }) {
  const name = kind === "chat" ? "message-circle" : kind === "imaging" ? "scan-line" : kind === "report" ? "file-text" : "stethoscope";
  return (
    <span className={`ds-activity__ico${kind === "chat" ? " ds-activity__ico--ai" : ""}`} aria-hidden>
      <Icon name={name} size={16} />
    </span>
  );
}

export function AccountMenu({
  user,
  onClose,
  style
}: {
  user: SessionUser;
  onClose: () => void;
  style?: CSSProperties;
}) {
  const next = typeof window !== "undefined" ? encodeURIComponent(window.location.pathname) : "";
  return (
    <div className="ds-popover" role="menu" aria-label="Account" style={{ width: 280, ...style }}>
      <div className="ds-row" style={{ padding: "10px 10px 12px", gap: 12 }}>
        <span className="ds-avatar" style={{ ["--av" as string]: "40px" }} aria-hidden>
          {user ? initials(user.name) : <Icon name="user-round" size={18} />}
        </span>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 14 }}>{user?.name?.replace(/^\d+_/, "") ?? "Guest"}</div>
          <div className="ds-tiny" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
            {user ? user.email : "Using the medical workspace without an account"}
          </div>
        </div>
      </div>
      <div className="ds-menu-sep" />
      <Link role="menuitem" href="/platform" className="ds-menu-item" onClick={onClose}>
        <Icon name="users-round" size={16} /> {PLATFORM_LABEL}
      </Link>
      <Link role="menuitem" href="/history" className="ds-menu-item" onClick={onClose}>
        <Icon name="history" size={16} /> Your history
      </Link>
      <Link role="menuitem" href="/about" className="ds-menu-item" onClick={onClose}>
        <Icon name="shield-check" size={16} /> Trust &amp; sources
      </Link>
      <div className="ds-menu-sep" />
      {user ? (
        <button
          role="menuitem"
          type="button"
          className="ds-menu-item"
          onClick={() => {
            void signOut().then((ok) => {
              if (ok) window.location.assign("/login");
              else window.alert(SIGN_OUT_FAILED);
            });
          }}
        >
          <Icon name="log-out" size={16} /> Sign out
        </button>
      ) : (
        <Link role="menuitem" href={`/login?next=${next}`} className="ds-menu-item" onClick={onClose}>
          <Icon name="log-in" size={16} /> Sign in to the platform
        </Link>
      )}
    </div>
  );
}

export function TopBar({
  crumbs,
  pathname,
  health,
  onOpenStatus,
  onOpenMenu,
  onOpenSearch,
  onToggleTheme,
  isDark,
  user,
  activity,
  activityLoading,
  onOpenActivity
}: {
  crumbs: Crumb[];
  pathname: string;
  health: SystemHealth;
  onOpenStatus: () => void;
  onOpenMenu: () => void;
  onOpenSearch: () => void;
  /** Receives the click point so the theme change can reveal from the button. */
  onToggleTheme: (origin?: { x: number; y: number }) => void;
  isDark: boolean;
  user: SessionUser;
  activity: ActivityItem[];
  activityLoading: boolean;
  onOpenActivity: () => void;
}) {
  const [scrolled, setScrolled] = useState(false);
  const [menu, setMenu] = useState<"activity" | "account" | null>(null);
  const [seenAt, setSeenAt] = useState<number>(0);
  const actRef = useRef<HTMLDivElement>(null);
  const accRef = useRef<HTMLDivElement>(null);
  useDismiss(menu !== null, () => setMenu(null), [actRef, accRef]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reads localStorage after mount; the server render has no storage
      setSeenAt(Number(window.localStorage.getItem(ACTIVITY_SEEN_KEY) || 0));
    } catch {
      /* ignore */
    }
  }, []);

  const unread = activity.some((a) => a.at > seenAt);
  const statusTone = health.state === "online" ? "success" : health.state === "degraded" ? "warning" : health.state === "offline" ? "danger" : "idle";
  const statusLabel =
    health.state === "online"
      ? "All systems operational"
      : health.state === "degraded"
        ? "Partially available"
        : health.state === "offline"
          ? "API offline"
          : "Checking status…";
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

  function openActivity() {
    const next = menu === "activity" ? null : "activity";
    setMenu(next);
    if (next) {
      onOpenActivity();
      const now = Date.now();
      setSeenAt(now);
      try {
        window.localStorage.setItem(ACTIVITY_SEEN_KEY, String(now));
      } catch {
        /* ignore */
      }
    }
  }

  return (
    <header className="ds-topbar" data-scrolled={scrolled ? "true" : undefined}>
      <button type="button" className="ds-icon-btn ds-topbar__menu" onClick={onOpenMenu} aria-label="Open navigation">
        <Icon name="menu" size={20} />
      </button>
      <Link href="/dashboard" className="ds-topbar__brand" aria-label="Agents Assemble — Home">
        <BrandMark size={34} />
        <span className="ds-brand__text">
          <span className="ds-brand__name">Agents Assemble</span>
        </span>
      </Link>

      {/* Still Water: pill navigation in the bar. Night Garden: breadcrumbs (the sidebar navigates). */}
      <div className="ds-topnav-wrap ds-when-light">
        <TopNav pathname={pathname} />
      </div>

      <nav className="ds-crumbs ds-when-dark" aria-label="Breadcrumb">
        <Link href="/dashboard" aria-label="Dashboard">
          <Icon name="house" size={15} />
        </Link>
        {crumbs.map((c, i) => (
          <span key={`${c.label}-${i}`} className="ds-row" style={{ gap: 6, minWidth: 0 }}>
            <Icon name="chevron-right" size={13} />
            {c.href && i < crumbs.length - 1 ? (
              <Link href={c.href}>{c.label}</Link>
            ) : (
              <span aria-current="page">{c.label}</span>
            )}
          </span>
        ))}
      </nav>

      <div className="ds-topbar__actions">
        <button
          type="button"
          className="ds-icon-btn ds-topbar__status ds-when-light"
          onClick={onOpenStatus}
          aria-label={`${statusLabel}. ${health.detail}`}
          title={statusLabel}
        >
          <LiveDot tone={statusTone} still={health.state === "checking"} />
        </button>

        <button type="button" className="ds-search-trigger" onClick={onOpenSearch} aria-label="Search diseases, models and pages" aria-keyshortcuts="Control+K Meta+K /">
          <Icon name="search" size={17} />
          <span className="ds-search-trigger__label">Search diseases, pages…</span>
          <span className="ds-search-trigger__keys" aria-hidden>
            <span className="ds-kbd">{isMac ? "⌘" : "Ctrl"}</span>
            <span className="ds-kbd">K</span>
          </span>
        </button>

        <div className="ds-anchor" ref={actRef}>
          <button
            type="button"
            className="ds-icon-btn"
            onClick={openActivity}
            aria-expanded={menu === "activity"}
            aria-haspopup="dialog"
            aria-label={unread ? "Recent activity — new items" : "Recent activity"}
          >
            <Icon name="bell" size={19} />
            {unread ? <span className="ds-icon-btn__dot" aria-hidden /> : null}
          </button>
          {menu === "activity" ? (
            <div className="ds-popover ds-activity" role="dialog" aria-label="Recent activity">
              <div className="ds-activity__head">
                <span className="ds-h4" style={{ fontSize: 15 }}>
                  Recent activity
                </span>
                <span className="ds-tiny">This device &amp; saved Q&amp;A</span>
              </div>
              <div className="ds-activity__list">
                {activityLoading && activity.length === 0 ? (
                  <div style={{ display: "grid", gap: 12, padding: 10 }}>
                    {[0, 1, 2].map((i) => (
                      <div key={i} className="ds-row" style={{ gap: 12 }}>
                        <Skeleton w={32} h={32} r={8} />
                        <div style={{ flex: 1, display: "grid", gap: 6 }}>
                          <Skeleton h={11} />
                          <Skeleton w="50%" h={10} />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : activity.length === 0 ? (
                  <div className="ds-state ds-state--compact" style={{ padding: "28px 16px" }}>
                    <p className="ds-state__desc">
                      Nothing yet. Detections you run, reports you analyze and questions you ask will appear here.
                    </p>
                  </div>
                ) : (
                  activity.map((a) => (
                    <Link key={a.id} href={a.href} className="ds-activity__item" onClick={() => setMenu(null)}>
                      <ActivityIcon kind={a.kind} />
                      <span style={{ minWidth: 0 }}>
                        <span className="ds-activity__title">{a.title}</span>
                        <span className="ds-activity__meta" style={{ display: "block" }}>
                          {a.meta} · {timeAgo(a.at)}
                        </span>
                      </span>
                    </Link>
                  ))
                )}
              </div>
              <div className="ds-activity__foot">
                <Link href="/history" className="ds-link" onClick={() => setMenu(null)} style={{ fontSize: 13 }}>
                  View full history
                </Link>
              </div>
            </div>
          ) : null}
        </div>

        <button
          type="button"
          className="ds-icon-btn ds-theme-btn"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            onToggleTheme({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
          }}
          aria-label={isDark ? "Switch to Still Water (light)" : "Switch to Night Garden (dark)"}
          title={isDark ? "Still Water · light" : "Night Garden · dark"}
        >
          <Icon name={isDark ? "sun" : "moon"} size={19} />
        </button>

        <span className="ds-topbar__divider" aria-hidden />

        <div className="ds-anchor" ref={accRef}>
          <button
            type="button"
            className="ds-avatar-btn"
            onClick={() => setMenu(menu === "account" ? null : "account")}
            aria-expanded={menu === "account"}
            aria-haspopup="menu"
            aria-label="Account menu"
          >
            <span className="ds-avatar" style={{ ["--av" as string]: "32px" }} aria-hidden>
              {user ? initials(user.name) : <Icon name="user-round" size={16} />}
            </span>
            <Icon name="chevron-down" size={15} className="ds-faint ds-avatar-btn__name" />
          </button>
          {menu === "account" ? <AccountMenu user={user} onClose={() => setMenu(null)} /> : null}
        </div>
      </div>
    </header>
  );
}
