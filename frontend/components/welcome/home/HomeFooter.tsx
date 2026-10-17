import Link from "next/link";
import { Icon } from "../../ds/icons";
import { FooterAccountLinks } from "./AuthActions";
import { HomeBrand } from "./HomeBrand";

const EXPLORE = [
  { href: "/hub", label: "Medical Hub" },
  { href: "/report", label: "Report Analyzer" },
  { href: "/chat", label: "Patient Chat" },
];

const TRUST = [
  { href: "/about", label: "Trust Center" },
  { href: "/about#models", label: "How models are evaluated" },
  { href: "/about#privacy", label: "Privacy and storage" },
];

function LinkColumn({ id, title, links }: { id: string; title: string; links: { href: string; label: string }[] }) {
  return (
    <div className="sw-home-footer__col">
      <p id={id} className="sw-home-footer__title">
        {title}
      </p>
      <ul className="sw-home-footer__links" aria-labelledby={id}>
        {links.map((link) => (
          <li key={link.href}>
            <Link href={link.href}>{link.label}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function HomeFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="sw-home-footer sw-on-dark">
      {/* Revealed on scroll like the sections above: the links, then the notice, then the bar. One reveal for the
          whole block, keyed to its top edge: the bar sits in the last tenth of the screen even when the page is
          scrolled to the end, below the reveal line (lib/use-reveal.ts), so it could never trigger on its own. */}
      <div className="sw-container" data-sw-reveal="stagger">
        <div className="sw-home-footer__grid">
          <div className="sw-home-footer__about">
            <HomeBrand sub="by Agents Assemble" />
            <p className="sw-home-footer__blurb">A calm place for patients and doctors to book visits, talk and keep track of care.</p>
          </div>

          <LinkColumn id="sw-footer-explore" title="Explore" links={EXPLORE} />

          <div className="sw-home-footer__col">
            <p id="sw-footer-account" className="sw-home-footer__title">
              Your account
            </p>
            <FooterAccountLinks labelledBy="sw-footer-account" />
          </div>

          <LinkColumn id="sw-footer-trust" title="Trust" links={TRUST} />
        </div>

        <div className="sw-card sw-card--glass sw-home-footer__emergency">
          <Icon name="triangle-alert" size={20} />
          <p>
            <strong>Not for emergencies.</strong> If you or someone near you may be in danger, call 112 now. Soft Wellness offers
            educational support and does not replace a doctor.
          </p>
        </div>

        <div className="sw-home-footer__bar">
          <p>&copy; {year} Soft Wellness</p>
          <p>Built by Agents Assemble</p>
        </div>
      </div>
    </footer>
  );
}
