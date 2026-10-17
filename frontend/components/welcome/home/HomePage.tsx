import { MARKETPLACE_ENABLED } from "../../../lib/features";
import { CardGlow } from "./CardGlow";
import { ClosingCta } from "./ClosingCta";
import { ForDoctors } from "./ForDoctors";
import { HomeFooter } from "./HomeFooter";
import { HomeHeader } from "./HomeHeader";
import { HomeHero } from "./HomeHero";
import { HonestAi } from "./HonestAi";
import { HowItWorks } from "./HowItWorks";
import { HomeSessionProvider } from "./session";
import { HomeThemeRoot } from "./theme";
import { TrustSection } from "./TrustSection";

/**
 * Typefaces of the three Doctors & Patients themes: Albert Sans (Nordic
 * Morning), Sora (Deep Harbor), Fraunces with DM Sans (Sage Journal; DM Sans
 * comes with the root layout). The same URL as app/platform/layout.tsx, so
 * React loads the stylesheet once for both.
 */
const PT_FONTS =
  "https://fonts.googleapis.com/css2?family=Albert+Sans:wght@300;400;500;600;700&family=Fraunces:ital,opsz,wght@0,9..144,400;0,9..144,500;0,9..144,600;1,9..144,400&family=Sora:wght@300;400;500;600;700&display=swap";

/**
 * The public home page at "/". Everyone sees it, signed in or not; it never
 * redirects. It wears the Doctors & Patients theme the visitor chose for the
 * platform (Nordic Morning by default), and the header can switch it.
 * Sections are server components; only the header, the theme, the session
 * check, the scroll reveal and the card glow (one pointer listener) run in
 * the browser. Styles: the "Home page" block in styles/ds/pages/welcome.css.
 */
export function HomePage() {
  return (
    <HomeSessionProvider>
      <link rel="stylesheet" href={PT_FONTS} precedence="default" />
      <HomeThemeRoot className="sw-welcome sw-home">
        <a href="#main" className="sw-skip">
          Skip to main content
        </a>
        <HomeHeader />
        <main id="main" className="sw-home-main">
          <HomeHero />
          <HowItWorks />
          {MARKETPLACE_ENABLED ? <ForDoctors /> : null}
          <HonestAi />
          <TrustSection />
          <ClosingCta />
        </main>
        <HomeFooter />
        <CardGlow />
      </HomeThemeRoot>
    </HomeSessionProvider>
  );
}
