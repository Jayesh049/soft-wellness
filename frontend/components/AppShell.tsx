"use client";

import { type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { metaForPath } from "../lib/page-meta";
import { ThemeSwitcher } from "../lib/theme";
import type { DiseaseSummary } from "../lib/types";
import { SidebarDiseaseDropdowns } from "./SidebarDiseaseDropdowns";

const MAIN_NAV = [
  { href: "/platform", label: "Doctors & Patients", icon: "ti-stethoscope", match: (p: string) => p.startsWith("/platform") },
  { href: "/hub", label: "Disease Hub", icon: "ti-layout-grid", match: (p: string) => p === "/hub" || p.startsWith("/diseases/") },
  { href: "/test-lab", label: "Test Lab", icon: "ti-flask", match: (p: string) => p.startsWith("/test-lab") },
  { href: "/chat", label: "Patient Chat", icon: "ti-message-2", match: (p: string) => p.startsWith("/chat") },
  { href: "/report", label: "Report Analyzer", icon: "ti-file-analytics", match: (p: string) => p.startsWith("/report") },
  { href: "/history", label: "History", icon: "ti-history", match: (p: string) => p.startsWith("/history") },
  { href: "/about", label: "About & Sources", icon: "ti-info-circle", match: (p: string) => p.startsWith("/about") }
];

const CARE_NAV = [
  { href: "/care/foods", label: "Foods & Nutrition", icon: "ti-salad" },
  { href: "/care/elements", label: "Element Details", icon: "ti-atom-2" },
  { href: "/care/yoga", label: "Yoga & Exercises", icon: "ti-yoga" }
];

export function AppShell({
  diseases,
  children
}: {
  diseases: DiseaseSummary[];
  children: ReactNode;
}) {
  const pathname = usePathname() ?? "/";
  const meta = metaForPath(pathname);

  /* Full-bleed My Health Journal — no Agents Assemble chrome */
  if (pathname.startsWith("/report/results")) {
    return <>{children}</>;
  }

  return (
    <div className="stunning-app">
      <div className="stunning-shell">
        <aside className="stunning-sb" aria-label="Section navigation">
          <div className="sb-logo">
            <Link className="brand" href="/platform">
              <span className="brand-mark" aria-hidden>
                <i className="ti ti-activity-heartbeat" />
              </span>
              <span className="brand-text">
                <span className="brand-name">Agents Assemble</span>
                <span className="brand-tag">Medical Intelligence</span>
              </span>
            </Link>
          </div>

          <nav className="sb-nav">
            <div className="nav-sec">
              <div className="nav-sec-lbl">Navigation</div>
              {MAIN_NAV.map((item) => {
                const on = item.match(pathname);
                return (
                  <Link key={item.href} href={item.href} className={`ni${on ? " on" : ""}`}>
                    <i className={`ti ${item.icon} ni-ic`} aria-hidden />
                    <span className="ni-label">{item.label}</span>
                    {item.href === "/hub" ? <span className="ni-badge">{diseases.length || "—"}</span> : null}
                  </Link>
                );
              })}
            </div>

            <div className="nav-sec">
              <div className="nav-sec-lbl">Care plan</div>
              {CARE_NAV.map((item) => {
                const on = pathname === item.href;
                return (
                  <Link key={item.href} href={item.href} className={`ni${on ? " on" : ""}`}>
                    <i className={`ti ${item.icon} ni-ic`} aria-hidden />
                    <span className="ni-label">{item.label}</span>
                  </Link>
                );
              })}
            </div>

            <SidebarDiseaseDropdowns diseases={diseases} />
          </nav>

          <div className="sb-foot">
            <div className="status-row">
              <span className="status-dot" />
              <span className="status-txt">All systems operational</span>
            </div>
          </div>
        </aside>

        <div className="stunning-mn">
          <header className="stunning-tb">
            <div className="tb-head">
              <div className="tb-title">{meta.title}</div>
              <div className="tb-sub">{meta.subtitle}</div>
            </div>
            <div className="tb-actions">
              <ThemeSwitcher />
            </div>
          </header>

          <main className="stunning-content">{children}</main>
        </div>
      </div>
    </div>
  );
}
