import "./globals.css";
import "../styles/stunning.css";
import "../styles/themes.css";
import "../styles/motion.css";
import "../styles/clinical-report.css";
import "../styles/health-journal.css";
import "../styles/welcome.css";
import "../styles/leaf-loader.css";
import "../styles/calm-loader.css";
import "../styles/auth.css";
import "../styles/platform.css";
import "../styles/organ-bodymap.css";
import "../styles/body-lab.css";
import "../styles/aa-system.css";
import "../styles/care.css";
import "../styles/tour.css";
// Agents Assemble design system: loaded last so it owns the cascade.
import "../styles/ds/tokens.css";
import "../styles/ds/base.css";
import "../styles/ds/motion.css";
import "../styles/ds/components.css";
import "../styles/ds/shell.css";
import "../styles/ds/pages/dashboard.css";
import "../styles/ds/pages/hub.css";
import "../styles/ds/pages/disease.css";
import "../styles/ds/pages/testlab.css";
import "../styles/ds/pages/chat.css";
import "../styles/ds/pages/report.css";
import "../styles/ds/pages/history.css";
import "../styles/ds/pages/about.css";
import "../styles/ds/pages/ml.css";
// Doctors & Patients theme tokens (.pt[data-pt]): the home page (/) and the sign-in
// screens wear them as well as /platform. Loaded after every Medical Hub file, as
// it was under /platform, and before welcome.css so the welcome rules win ties.
import "../styles/pt/pt-core.css";
// Soft Wellness home (/) and sign-in screens: theme mapping, motion, reveal. Loaded
// after components.css so its scoped .ds-btn skin wins in both themes.
import "../styles/ds/pages/welcome.css";
import type { ReactNode } from "react";
import { Providers } from "../components/Providers";

// Fonts are loaded at runtime via the <link> below (not next/font/google), so a
// production build never needs network access to fonts.gstatic.com. The
// --font-* CSS variables are defined in globals.css.

// Resolve the stored theme before first paint. Light is the default; legacy
// dark palette ids still map to dark so returning users keep their choice.
const themeInitScript = `(function(){try{var k=localStorage.getItem('aa-theme');var dark={dark:1,lab:1,moonlit:1,interactive:1};document.documentElement.setAttribute('data-theme',dark[k]?'dark':'light');}catch(e){document.documentElement.setAttribute('data-theme','light');}})();`;

// The Willow loader paints before React loads, so decide its look here too:
// night water under Night Garden or Deep Harbor (wl-night, wl-harbor), and
// start already settled once the opening scene has played in this tab (wl-seen).
// Mirrors syncNightMode() in components/ui/CalmLoader.tsx.
// On the home page and the sign-in screens, which wear the Doctors & Patients
// theme, it also marks <html> with the stored theme (data-pt-boot) so the canvas
// matches it before the page is parsed (styles/ds/pages/welcome.css).
const loaderInitScript = `(function(){try{var d=document.documentElement,p=location.pathname,s=localStorage;var plat=p==='/platform'||p.indexOf('/platform/')===0||(p==='/'&&s.getItem('platform_signed_in')==='1');var harbor=plat&&s.getItem('aa-platform-theme')==='harbor';var night=plat?harbor:d.getAttribute('data-theme')==='dark';if(night)d.classList.add('wl-night');if(harbor)d.classList.add('wl-harbor');if(p==='/'||p==='/login'||p==='/signup'){var t=s.getItem('aa-platform-theme');d.setAttribute('data-pt-boot',t==='harbor'||t==='sage'?t:'nordic');}if(sessionStorage.getItem('aa-wl-intro')==='1')d.classList.add('wl-seen');}catch(e){}})();`;

export const metadata = {
  title: {
    default: "Agents Assemble · Medical Intelligence",
    template: "%s · Agents Assemble"
  },
  description:
    "Technology with human care: AI disease checks, lab report reading, patient chat and a personal health space. For education; it does not replace a doctor."
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,500;0,600;0,700;1,400;1,500&family=DM+Mono:wght@400;500&family=DM+Sans:ital,opsz,wght@0,9..40,300;0,9..40,400;0,9..40,500;0,9..40,600;0,9..40,700;1,9..40,400&family=Figtree:wght@400;500;600;700&family=Hanken+Grotesk:wght@400;500;600;700&family=Inter:wght@400;500;600;700&family=Instrument+Serif:ital@0;1&family=Lora:ital,wght@0,400;0,500;0,600;1,400;1,500&family=Playfair+Display:ital,wght@0,500;0,600;0,700;1,500&display=swap"
          rel="stylesheet"
        />
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@3.19.0/dist/tabler-icons.min.css"
        />
        <script dangerouslySetInnerHTML={{ __html: themeInitScript + loaderInitScript }} />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
