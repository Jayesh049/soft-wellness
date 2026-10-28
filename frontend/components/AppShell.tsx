"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useTheme } from "../lib/theme";
import type { DiseaseSummary } from "../lib/types";
import { useModalA11y } from "../lib/use-modal-a11y";
import { Sidebar } from "./shell/Sidebar";
import { AccountMenu, TopBar } from "./shell/TopBar";
import { CommandPalette } from "./shell/CommandPalette";
import { crumbsFor } from "./shell/nav";
import { ShellContext, useRecentActivity, useSessionUser, useSystemHealth } from "./shell/hooks";
import { ToastProvider } from "./ds/Toast";
import { Modal } from "./ds/Overlay";
import { Button } from "./ds/Button";
import { StatusBadge } from "./ds/Badge";
import { Icon } from "./ds/icons";
import { useDismiss, useScrollLock } from "./ds/hooks";
import { timeAgo } from "./ds/format";
import { useGlowTracker } from "./ds/Ambient";

/**
 * Agents Assemble application shell: sidebar · top context bar · content.
 * Same props as before (diseases come from the server layout), so every route
 * keeps working; only the chrome and navigation are new.
 */
export function AppShell({ diseases, children }: { diseases: DiseaseSummary[]; children: ReactNode }) {
  const pathname = usePathname() ?? "/";

  /* Full-bleed My Health Journal keeps its own chrome. */
  if (pathname.startsWith("/report/results")) {
    return <>{children}</>;
  }

  return (
    <ToastProvider>
      <ShellFrame diseases={diseases} pathname={pathname}>
        {children}
      </ShellFrame>
    </ToastProvider>
  );
}

function ShellFrame({ diseases, pathname, children }: { diseases: DiseaseSummary[]; pathname: string; children: ReactNode }) {
  const { isDark, toggleTheme } = useTheme();
  const health = useSystemHealth();
  useGlowTracker();
  const { user } = useSessionUser();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [railOpen, setRailOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const sidebarWrapRef = useRef<HTMLDivElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);

  const bySlug = useMemo(() => new Map(diseases.map((d) => [d.slug, d])), [diseases]);
  const categoryOf = useCallback((slug: string) => bySlug.get(slug)?.category, [bySlug]);
  const activity = useRecentActivity(categoryOf, 6);
  const crumbs = useMemo(() => crumbsFor(pathname, (s) => bySlug.get(s)?.name), [pathname, bySlug]);
  const shared = useMemo(
    () => ({ health, user }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [health.state, health.api, health.db, health.llmProvider, health.checkedAt, health.detail, user]
  );

  // Close transient navigation whenever the route changes.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the route also changes by back, forward and redirects, which no handler here sees
    setMobileOpen(false);
    setRailOpen(false);
    setAccountOpen(false);
  }, [pathname]);

  useModalA11y(mobileOpen, () => setMobileOpen(false), sidebarWrapRef);
  useScrollLock(mobileOpen);
  useDismiss(accountOpen, () => setAccountOpen(false), [accountRef]);

  // ⌘K / Ctrl+K and "/" open search (not while typing in a field).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = !!target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const closePalette = useCallback(() => setPaletteOpen(false), []);

  return (
    <ShellContext.Provider value={shared}>
    <div className="ds-app">
      <a href="#ds-main" className="ds-skip-link">
        Skip to content
      </a>
      <div className="ds-shell" data-mobile-open={mobileOpen ? "true" : undefined} data-rail-open={railOpen ? "true" : undefined}>
        <div ref={sidebarWrapRef} style={{ display: "contents" }}>
          <Sidebar
            diseases={diseases}
            pathname={pathname}
            health={health}
            user={user}
            railOpen={railOpen}
            onToggleRail={() => setRailOpen((v) => !v)}
            onOpenStatus={() => setStatusOpen(true)}
            onOpenProfile={() => setAccountOpen((v) => !v)}
          />
        </div>
        {mobileOpen ? <div className="ds-mobile-scrim" onClick={() => setMobileOpen(false)} aria-hidden /> : null}

        <div className="ds-main-col">
          <TopBar
            crumbs={crumbs}
            pathname={pathname}
            health={health}
            onOpenStatus={() => setStatusOpen(true)}
            onOpenMenu={() => setMobileOpen(true)}
            onOpenSearch={() => setPaletteOpen(true)}
            onToggleTheme={toggleTheme}
            isDark={isDark}
            user={user}
            activity={activity.items}
            activityLoading={activity.loading}
            onOpenActivity={activity.reload}
          />
          <main id="ds-main" className="ds-content" tabIndex={-1}>
            {children}
          </main>
        </div>
      </div>

      {/* Account menu opened from the sidebar profile row */}
      {accountOpen ? (
        <div
          ref={accountRef}
          className="ds-anchor ds-anchor--up"
          style={{ position: "fixed", left: 12, bottom: 70, zIndex: 60 }}
        >
          <AccountMenu user={user} onClose={() => setAccountOpen(false)} />
        </div>
      ) : null}

      <CommandPalette open={paletteOpen} onClose={closePalette} diseases={diseases} onToggleTheme={toggleTheme} isDark={isDark} />

      <Modal
        open={statusOpen}
        onClose={() => setStatusOpen(false)}
        title="System status"
        description="Live checks against the Agents Assemble API. Results refresh every minute."
        icon="activity"
        footer={
          <>
            <Button variant="ghost" href="/ml/setup" onClick={() => setStatusOpen(false)}>
              Setup guide
            </Button>
            <Button variant="secondary" iconLeft="refresh-cw" onClick={health.refresh}>
              Check again
            </Button>
          </>
        }
      >
        <div className="ds-status-rows">
          <div className="ds-status-row">
            <Icon name="server" size={17} />
            <span className="ds-status-row__label">API service</span>
            <StatusBadge status={health.api == null ? "checking" : health.api ? "online" : "offline"} />
          </div>
          <div className="ds-status-row">
            <Icon name="database" size={17} />
            <span className="ds-status-row__label">Postgres database</span>
            <StatusBadge
              status={health.db == null ? (health.api === false ? "offline" : "checking") : health.db ? "online" : "offline"}
              label={health.db == null && health.api === false ? "Unknown" : undefined}
            />
          </div>
          <div className="ds-status-row">
            <Icon name="bot" size={17} />
            <span className="ds-status-row__label">Chat language model</span>
            {health.llmProvider ? (
              <StatusBadge status="online" label={health.llmProvider[0]!.toUpperCase() + health.llmProvider.slice(1)} />
            ) : (
              <StatusBadge status={health.state === "checking" ? "checking" : "optional"} label={health.state === "checking" ? undefined : "Not configured"} />
            )}
          </div>
        </div>
        <p className="ds-tiny" style={{ marginTop: 12 }}>
          {health.checkedAt ? `Last checked ${timeAgo(health.checkedAt)}.` : "Checking…"} {health.detail}
        </p>
      </Modal>
    </div>
    </ShellContext.Provider>
  );
}
