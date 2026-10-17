"use client";

import { useEffect, type ReactNode } from "react";
import { ThemeProvider } from "../lib/theme";
import { WelcomeSplash } from "./welcome/WelcomeSplash";
import { TourProvider } from "../lib/tour/TourContext";
import { GuidedTour } from "./tour/GuidedTour";
import { LoadingGateProvider } from "../lib/loading-gate";
import { startSessionKeepAlive } from "../lib/session-fetch";

// Google's provider is not here: GoogleAuthButton wraps itself, so Google's
// script loads only on the sign-in and sign-up screens, not on every page.
export function Providers({ children }: { children: ReactNode }) {
  // Renews the 15-minute access cookie while any page is open (no-op when signed out).
  useEffect(() => startSessionKeepAlive(), []);

  return (
    <ThemeProvider>
      <LoadingGateProvider>
        <TourProvider>
          <WelcomeSplash />
          {children}
          <GuidedTour />
        </TourProvider>
      </LoadingGateProvider>
    </ThemeProvider>
  );
}
