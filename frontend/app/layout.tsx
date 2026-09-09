import "./globals.css";
import "../styles/stunning.css";
import "../styles/themes.css";
import "../styles/motion.css";
import "../styles/clinical-report.css";
import "../styles/health-journal.css";
import "../styles/welcome.css";
import "../styles/leaf-loader.css";
import "../styles/calm-loader.css";
import "../styles/health-flashcards.css";
import "../styles/auth.css";
import "../styles/platform.css";
import "../styles/medical-hub-standalone.css";
import "../styles/agents-assemble.css";
import "../styles/mcp-tester.css";
import "../styles/flashcard-deck.css";
import "../styles/organ-bodymap.css";
import "../styles/body-lab.css";
import "../styles/aa-system.css";
import "../styles/care.css";
import "../styles/test-lab.css";
import "../styles/tour.css";
import type { ReactNode } from "react";
import { Providers } from "../components/Providers";

// Fonts are loaded at runtime via the <link> below (not next/font/google), so a
// production build never needs network access to fonts.gstatic.com. The
// --font-* CSS variables are defined in globals.css.

// Resolve the stored theme to the new two-mode model (dark default + light),
// mapping any legacy palette id to the closest mode, before first paint.
const themeInitScript = `(function(){try{var k=localStorage.getItem('aa-theme');var light={light:1,green:1,dawn:1,mist:1,canopy:1};k=light[k]?'light':'dark';document.documentElement.setAttribute('data-theme',k);}catch(e){document.documentElement.setAttribute('data-theme','dark');}})();`;

export const metadata = {
  title: "Agents Assemble — Doctor & Patient Platform",
  description: "Sign in to the doctor/patient platform, consultations, and medical education tools."
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500&family=DM+Mono:wght@400;500&family=DM+Sans:ital,opsz,wght@0,9..40,300;0,9..40,400;0,9..40,500;0,9..40,600;0,9..40,700;1,9..40,400&family=Inter:wght@400;500;600;700&family=Lora:ital,wght@0,400;0,500;0,600;1,400;1,500&family=Playfair+Display:ital,wght@0,500;0,600;0,700;1,500&display=swap"
          rel="stylesheet"
        />
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@3.19.0/dist/tabler-icons.min.css"
        />
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
