import "./globals.css";
import "../styles/stunning.css";
import "../styles/themes.css";
import "../styles/clinical-report.css";
import "../styles/welcome.css";
import "../styles/health-flashcards.css";
import "../styles/auth.css";
import "../styles/platform.css";
import "../styles/medical-hub-standalone.css";
import "../styles/agents-assemble.css";
import "../styles/mcp-tester.css";
import "../styles/flashcard-deck.css";
import "../styles/organ-bodymap.css";
import type { ReactNode } from "react";
import { Providers } from "../components/Providers";

// Fonts are loaded at runtime via the <link> below (not next/font/google), so a
// production build never needs network access to fonts.gstatic.com. The
// --font-* CSS variables are defined in globals.css.

const themeInitScript = `(function(){try{var k=localStorage.getItem('aa-theme');var map={dark:'moonlit',light:'green'};if(map[k])k=map[k];if(['green','dawn','mist','canopy','moonlit'].indexOf(k)<0)k='green';document.documentElement.setAttribute('data-theme',k);}catch(e){document.documentElement.setAttribute('data-theme','green');}})();`;

export const metadata = {
  title: "Agents Assemble — Doctor & Patient Platform",
  description: "Sign in to the doctor/patient platform, consultations, and medical education tools."
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="green" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,600;1,400&family=DM+Mono:wght@400;500&family=DM+Sans:wght@300;400;500&family=DM+Serif+Display:ital@0;1&family=Lora:ital,wght@0,400;0,500;0,600;1,400&family=Newsreader:opsz,wght@6..72,400;6..72,500;6..72,600&family=Outfit:wght@300;400;500;600&family=Playfair+Display:ital,wght@0,400;0,700;1,400&family=Quicksand:wght@400;500;600;700&display=swap"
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
