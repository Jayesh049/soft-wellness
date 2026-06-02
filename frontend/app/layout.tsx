import "./globals.css";
import "../styles/stunning.css";
import "../styles/light-theme.css";
import "../styles/health-flashcards.css";
import "../styles/auth.css";
import "../styles/platform.css";
import "../styles/medical-hub-standalone.css";
import "../styles/agents-assemble.css";
import "../styles/mcp-tester.css";
import "../styles/flashcard-deck.css";
import "../styles/organ-bodymap.css";
import type { ReactNode } from "react";
import { DM_Sans, Lora, Outfit, Playfair_Display } from "next/font/google";
import { Providers } from "../components/Providers";

const fontDisplayDark = Playfair_Display({
  subsets: ["latin"],
  weight: ["400", "700"],
  style: ["normal", "italic"],
  variable: "--font-display"
});

const fontBodyDark = Outfit({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600"],
  variable: "--font-body"
});

const fontDisplayLight = Lora({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  style: ["normal", "italic"],
  variable: "--font-lora"
});

const fontBodyLight = DM_Sans({
  subsets: ["latin"],
  weight: ["300", "400", "500"],
  variable: "--font-dm"
});

const themeInitScript = `(function(){try{var t=localStorage.getItem('aa-theme');document.documentElement.setAttribute('data-theme',t==='light'?'light':'dark');}catch(e){document.documentElement.setAttribute('data-theme','dark');}})();`;

export const metadata = {
  title: "Agents Assemble — Doctor & Patient Platform",
  description: "Sign in to the doctor/patient platform, consultations, and medical education tools."
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const fontVars = `${fontDisplayDark.variable} ${fontBodyDark.variable} ${fontDisplayLight.variable} ${fontBodyLight.variable}`;

  return (
    <html lang="en" className={fontVars} data-theme="dark" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,600;1,400&family=DM+Sans:wght@300;400;500&family=Lora:ital,wght@0,400;0,500;0,600;1,400&family=DM+Serif+Display:ital@0;1&family=DM+Mono:wght@400;500&family=Outfit:wght@300;400;500;600&family=Playfair+Display:ital,wght@0,400;0,700;1,400&display=swap"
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
