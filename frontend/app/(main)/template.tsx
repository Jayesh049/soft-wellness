import type { ReactNode } from "react";

/**
 * Re-mounts on every navigation inside the shell, giving each page the same
 * quiet entrance: opacity 0 → 1, translateY 8px → 0, ~420ms ease-out.
 * (Sidebar and top bar live in the layout, so they never animate.)
 */
export default function MainTemplate({ children }: { children: ReactNode }) {
  return <div className="ds-page-enter">{children}</div>;
}
