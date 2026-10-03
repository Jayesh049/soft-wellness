"use client";

import { RequireAuth } from "../../components/auth/AuthGate";
import PlatformApp from "../../components/platform/PlatformApp";
import { PtThemeProvider } from "../../components/platform/pt/theme";
import "../../styles/pt/pt-core.css";
import "../../styles/pt/pt-shell.css";
import "../../styles/pt/pt-views.css";
import "../../styles/pt/pt-home.css";
import "../../styles/pt/pt-appointments.css";
import "../../styles/pt/pt-consult.css";
import "../../styles/pt/pt-careteam.css";
import "../../styles/pt/pt-billing.css";
import "../../styles/pt/pt-messages.css";
import "../../styles/pt/pt-reminders.css";
import "../../styles/pt/pt-settings.css";
import "../../styles/pt/pt-profile.css";

/** Typefaces for the three themes: Albert Sans (Nordic Morning), Sora (Deep Harbor), Fraunces + DM Sans (Sage Journal). */
const PT_FONTS =
  "https://fonts.googleapis.com/css2?family=Albert+Sans:wght@300;400;500;600;700&family=Fraunces:ital,opsz,wght@0,9..144,400;0,9..144,500;0,9..144,600;1,9..144,400&family=Sora:wght@300;400;500;600;700&display=swap";

/**
 * PlatformApp lives in the layout so sidebar navigation does not remount the
 * shell on every /platform/* route change (which caused section flicker and
 * repeated boot loaders).
 */
export default function PlatformLayout({ children }: { children: React.ReactNode }) {
  return (
    <RequireAuth>
      <link rel="stylesheet" href={PT_FONTS} precedence="default" />
      <PtThemeProvider>
        <PlatformApp />
      </PtThemeProvider>
      {children}
    </RequireAuth>
  );
}
