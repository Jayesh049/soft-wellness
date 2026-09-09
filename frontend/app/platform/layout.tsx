"use client";

import { RequireAuth } from "../../components/auth/AuthGate";
import PlatformApp from "../../components/platform/PlatformApp";
import "../../styles/soft-wellness-shell.css";

/**
 * PlatformApp lives in the layout so sidebar navigation does not remount the
 * shell on every /platform/* route change (which caused section flicker and
 * repeated boot loaders).
 */
export default function PlatformLayout({ children }: { children: React.ReactNode }) {
  return (
    <RequireAuth>
      <PlatformApp />
      {children}
    </RequireAuth>
  );
}
