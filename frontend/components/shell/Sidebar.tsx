"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import type { DiseaseSummary } from "../../lib/types";
import { CATEGORY_META, diseaseTitle } from "../../lib/ds/disease-visuals";
import { trainingPill } from "../../lib/disease-training-pill";
import { Icon, type IconName } from "../ds/icons";
import { BrandMark } from "../ds/BrandMark";
import { LiveDot } from "../ds/Badge";
import { initials } from "../ds/format";
import { MAIN_NAV, ML_NAV } from "./nav";
import type { SessionUser, SystemHealth } from "./hooks";

type GroupId = "imaging" | "clinical" | "signal" | "ml";

function NavGroup({
  id,
  icon,
  label,
  count,
  open,
  onToggle,
  active,
  children
}: {
  id: GroupId;
  icon: IconName;
  label: string;
  count?: number;
  open: boolean;
  onToggle: () => void;
  active?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="ds-nav-group" data-open={open ? "true" : "false"}>
      <button
        type="button"
        className="ds-nav-item ds-nav-group__trigger"
        aria-expanded={open}
        aria-controls={`ds-nav-${id}`}
        onClick={onToggle}
        data-active={active && !open ? "true" : undefined}
        data-ds-tip={label}
      >
        <Icon name={icon} size={18} />
        <span className="ds-nav-item__label">{label}</span>
        {count != null ? <span className="ds-nav-item__badge">{count}</span> : null}
        <Icon name="chevron-right" size={15} className="ds-nav-item__chev" />
      </button>
      <div className="ds-nav-group__region" id={`ds-nav-${id}`}>
        <div className="ds-nav-group__inner" {...(!open ? { inert: true } : {})}>
          <div className="ds-nav-group__list">{children}</div>
        </div>
      </div>
    </div>
  );
}

function DiseaseLink({ d, path }: { d: DiseaseSummary; path: string }) {
  const href = `/diseases/${d.slug}`;
  // Rule-based diseases report implementation tests, never an accuracy.
  const rules = d.evaluation.kind === "rule-tests";
  const acc = rules || d.accuracy == null ? null : Math.round(d.accuracy * 100);
  const pill = trainingPill(d);
  const meta = rules ? "Rules" : acc != null ? `${acc}%` : pill.label;
  const metaTone = acc != null ? (acc >= 85 ? " ds-nav-sub__meta--good" : "") : pill.className === "tp-hf" ? " ds-nav-sub__meta--ai" : "";
  return (
    <Link href={href} className="ds-nav-sub" aria-current={path === href ? "page" : undefined} title={d.name}>
      <span className="ds-nav-sub__name">{diseaseTitle(d)}</span>
      <span
        className={`ds-nav-sub__meta${metaTone}`}
        title={rules ? "Rule-based scoring, checked on synthetic cases" : acc != null ? `${acc}% held-out test accuracy` : pill.label}
      >
        {meta}
      </span>
    </Link>
  );
}

export function Sidebar({
  diseases,
  pathname,
  health,
  user,
  onOpenStatus,
  onOpenProfile,
  railOpen,
  onToggleRail
}: {
  diseases: DiseaseSummary[];
  pathname: string;
  health: SystemHealth;
  user: SessionUser;
  onOpenStatus: () => void;
  onOpenProfile: () => void;
  railOpen: boolean;
  onToggleRail: () => void;
}) {
  const byCat = (c: DiseaseSummary["category"]) => diseases.filter((d) => d.category === c);
  const activeSlug = pathname.startsWith("/diseases/") ? pathname.split("/")[2] : null;
  const activeCat = activeSlug ? diseases.find((d) => d.slug === activeSlug)?.category : null;
  const onMl = pathname.startsWith("/ml/");

  const [open, setOpen] = useState<Record<GroupId, boolean>>({ imaging: false, clinical: false, signal: false, ml: false });

  // Reveal the group that contains the current page.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- opens the current page's group after any route change (links, back, forward); the reader can still fold it
    if (activeCat) setOpen((s) => ({ ...s, [activeCat]: true }));
    if (onMl) setOpen((s) => ({ ...s, ml: true }));
  }, [activeCat, onMl]);

  const toggle = (g: GroupId) => setOpen((s) => ({ ...s, [g]: !s[g] }));

  const statusTone = health.state === "online" ? "success" : health.state === "degraded" ? "warning" : health.state === "offline" ? "danger" : "idle";
  const statusTitle =
    health.state === "online"
      ? "All systems operational"
      : health.state === "degraded"
        ? "Partially available"
        : health.state === "offline"
          ? "API offline"
          : "Checking status…";

  return (
    <aside className="ds-sidebar" aria-label="Primary">
      <Link href="/dashboard" className="ds-brand" aria-label="Agents Assemble — Dashboard">
        <BrandMark />
        <span className="ds-brand__text">
          <span className="ds-brand__name">Agents Assemble</span>
          <span className="ds-brand__tag">Medical Intelligence</span>
        </span>
      </Link>

      <button
        type="button"
        className="ds-icon-btn ds-sidebar__rail-toggle"
        onClick={onToggleRail}
        aria-label={railOpen ? "Collapse navigation" : "Expand navigation"}
        aria-expanded={railOpen}
      >
        <Icon name={railOpen ? "panel-left-close" : "panel-left-open"} size={18} />
      </button>

      <div className="ds-sidebar__scroll">
        <div className="ds-nav-label">Workspace</div>
        <nav className="ds-nav" aria-label="Main">
          {MAIN_NAV.map((item) => {
            const on = item.match(pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                className="ds-nav-item"
                // "page" only on the page itself; on a page inside the section (/report/organs) the item is the current section.
                aria-current={on ? (pathname === item.href ? "page" : "true") : undefined}
                data-ds-tip={item.label}
              >
                <Icon name={item.icon} size={18} />
                <span className="ds-nav-item__label">{item.label}</span>
                {item.href === "/hub" ? <span className="ds-nav-item__badge">{diseases.length || "—"}</span> : null}
                {item.external ? (
                  <>
                    <span className="ds-nav-item__ext" aria-hidden>
                      <Icon name="arrow-up-right" size={14} />
                    </span>
                    <span className="ds-visually-hidden"> (separate signed-in platform)</span>
                  </>
                ) : null}
              </Link>
            );
          })}
        </nav>

        <div className="ds-nav-label">Disease categories</div>
        <nav className="ds-nav" aria-label="Disease categories">
          {(["imaging", "clinical", "signal"] as const).map((cat) => (
            <NavGroup
              key={cat}
              id={cat}
              icon={CATEGORY_META[cat].icon}
              label={CATEGORY_META[cat].label}
              count={byCat(cat).length}
              open={open[cat]}
              onToggle={() => toggle(cat)}
              active={activeCat === cat}
            >
              {byCat(cat).map((d) => (
                <DiseaseLink key={d.slug} d={d} path={pathname} />
              ))}
            </NavGroup>
          ))}
          <NavGroup id="ml" icon="brain-circuit" label="ML Sidecar" open={open.ml} onToggle={() => toggle("ml")} active={onMl}>
            {ML_NAV.map((item) => (
              <Link key={item.href} href={item.href} className="ds-nav-sub" aria-current={item.match(pathname) ? "page" : undefined}>
                <Icon name={item.icon} size={15} />
                <span className="ds-nav-sub__name">{item.label}</span>
              </Link>
            ))}
          </NavGroup>
        </nav>
      </div>

      <div className="ds-sidebar__foot">
        <button type="button" className="ds-status" onClick={onOpenStatus} aria-label={`${statusTitle}. ${health.detail}`} data-ds-tip={statusTitle}>
          <LiveDot tone={statusTone} still={health.state === "checking"} />
          <span className="ds-status__text">
            <span className="ds-status__title">{statusTitle}</span>
            <span className="ds-status__sub">{health.detail}</span>
          </span>
        </button>
        <button type="button" className="ds-profile" onClick={onOpenProfile} aria-label="Account" data-ds-tip={user?.name ?? "Guest"}>
          <span className="ds-avatar" style={{ ["--av" as string]: "34px" }} aria-hidden>
            {user ? initials(user.name) : <Icon name="user-round" size={16} />}
          </span>
          <span className="ds-profile__text">
            <span className="ds-profile__name">{user?.name?.replace(/^\d+_/, "") ?? "Guest"}</span>
            <span className="ds-profile__role">
              {user ? (user.role === "DOCTOR" ? "Doctor · Platform account" : "Patient · Platform account") : "Not signed in"}
            </span>
          </span>
          <Icon name="chevrons-up-down" size={15} />
        </button>
      </div>
    </aside>
  );
}
