"use client";

import { useEffect, type ReactNode } from "react";
import { GoogleOAuthProvider } from "@react-oauth/google";
import { ThemeProvider } from "../lib/theme";
import { WelcomeSplash } from "./welcome/WelcomeSplash";
import { TourProvider } from "../lib/tour/TourContext";
import { GuidedTour } from "./tour/GuidedTour";
import { LoadingGateProvider } from "../lib/loading-gate";
import { startSessionKeepAlive } from "../lib/session-fetch";

export function Providers({ children }: { children: ReactNode }) {
  const googleId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";
  // Renews the 15-minute access cookie while any page is open (no-op when signed out).
  useEffect(() => startSessionKeepAlive(), []);

  const inner = (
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

  if (!googleId) return inner;
  return <GoogleOAuthProvider clientId={googleId}>{inner}</GoogleOAuthProvider>;
}
