"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { metaForPath } from "../lib/page-meta";
import { ThemeSwitcher, useTheme } from "../lib/theme";
import type { DiseaseSummary } from "../lib/types";
import { SidebarDiseaseDropdowns } from "./SidebarDiseaseDropdowns";
import { LOADER_IMAGE } from "./ui/Loader";

const MAIN_NAV = [
  { href: "/platform", label: "Doctors & Patients", match: (p: string) => p.startsWith("/platform") },
  { href: "/hub", label: "Disease Hub", match: (p: string) => p === "/hub" || p.startsWith("/diseases/") },
  { href: "/chat", label: "Patient Chat", match: (p: string) => p.startsWith("/chat") },
  { href: "/report", label: "Report Analyzer", match: (p: string) => p.startsWith("/report") },
  { href: "/history", label: "History", match: (p: string) => p.startsWith("/history") },
  { href: "/about", label: "About & Sources", match: (p: string) => p.startsWith("/about") }
];

const TOP_TABS = [
  { href: "/platform", label: "Platform" },
  { href: "/hub", label: "Diseases" },
  { href: "/chat", label: "Chat" },
  { href: "/report", label: "Report" },
  { href: "/history", label: "History" },
  { href: "/about", label: "About" }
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
  const { meta: themeInfo } = useTheme();
  const brandIcon = themeInfo.glyph;
  const [brandBroken, setBrandBroken] = useState(false);

  return (
    <div className="stunning-app">
      <div className="bg-mesh" aria-hidden />
      <div className="stunning-shell">
        <aside className="stunning-sb" aria-label="Section navigation">
          <div className="sb-scan" aria-hidden />
          <div className="sb-logo">
            <Link className="brand" href="/platform">
              <div className="brand-mark">
                {brandBroken ? (
                  brandIcon
                ) : (
                  <img
                    className="brand-photo"
                    src={LOADER_IMAGE}
                    alt="Dr. Jungle"
                    onError={() => setBrandBroken(true)}
                  />
                )}
              </div>
              <div>
                <div className="brand-name">
                  Agents
                  <br />
                  Assemble
                </div>
                <div className="brand-tag">Medical Intelligence</div>
              </div>
            </Link>
          </div>

          <nav className="sb-nav">
            <div className="nav-sec">
              <div className="nav-sec-lbl">Navigation</div>
              {MAIN_NAV.map((item) => {
                const on = item.match(pathname);
                return (
                  <Link key={item.href} href={item.href} className={`ni${on ? " on" : ""}`}>
                    <span className="ni-dot" />
                    {item.label}
                    {item.href === "/hub" ? <span className="ni-badge">{diseases.length || "—"}</span> : null}
                  </Link>
                );
              })}
            </div>

            <SidebarDiseaseDropdowns diseases={diseases} />
          </nav>

          <div className="sb-foot">
            <div className="status-row">
              <span className="status-dot" />
              <span className="status-txt">MCP Tester Active</span>
            </div>
          </div>
        </aside>

        <div className="stunning-mn">
          <header className="stunning-tb">
            <div>
              <div className="tb-title">{meta.title}</div>
              <div className="tb-sub">{meta.subtitle}</div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <ThemeSwitcher />
              <div className="tab-row" role="tablist" aria-label="Primary sections">
                {TOP_TABS.map((tab) => {
                  const on =
                    tab.href === "/hub"
                      ? pathname === "/hub" || pathname.startsWith("/diseases/")
                      : pathname === tab.href || pathname.startsWith(`${tab.href}/`);
                  return (
                    <Link key={tab.href} href={tab.href} className={`tab${on ? " on" : ""}`} role="tab">
                      {tab.label}
                    </Link>
                  );
                })}
              </div>
            </div>
          </header>

          <main className="stunning-content">{children}</main>
        </div>
      </div>
    </div>
  );
}
