"use client";

import type { ReactNode } from "react";
import { GoogleOAuthProvider } from "@react-oauth/google";
import { ThemeProvider } from "../lib/theme";
import { WelcomeSplash } from "./welcome/WelcomeSplash";
import { TourProvider } from "../lib/tour/TourContext";
import { GuidedTour } from "./tour/GuidedTour";

export function Providers({ children }: { children: ReactNode }) {
  const googleId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";

  const inner = (
    <ThemeProvider>
      <TourProvider>
        <WelcomeSplash />
        {children}
        <GuidedTour />
      </TourProvider>
    </ThemeProvider>
  );

  if (!googleId) return inner;
  return <GoogleOAuthProvider clientId={googleId}>{inner}</GoogleOAuthProvider>;
}
