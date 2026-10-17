import Link from "next/link";
import { Icon, type IconName } from "../../ds/icons";
import { cssVars } from "./css-vars";

/**
 * Every statement here is true for this build and covered by an e2e spec:
 * session-cookies.spec, payment-honesty.spec, security-surface.spec (lockout)
 * and chat-safety.spec. Do not add claims that are not.
 */
const POINTS: { icon: IconName; title: string; text: string }[] = [
  {
    icon: "lock",
    title: "Your session stays in secure cookies",
    text: "Sign-in lives in httpOnly cookies that scripts on the page cannot read. Signing out ends the session on the server.",
  },
  {
    // Worded to hold in every payments mode (src/payments/mode.ts): sandbox and
    // provider test mode say "no money moves", payments off says "not available yet".
    icon: "file-text",
    title: "Honest about payments",
    text: "Billing always tells you how an invoice is paid. Test payments are labelled as tests and no money moves for them. If payments are off, it says so.",
  },
  {
    icon: "shield-alert",
    title: "Wrong passwords pause sign-in",
    text: "After too many failed attempts, sign-in for that one account is paused. Other accounts keep working.",
  },
  {
    icon: "triangle-alert",
    title: "Emergencies get a safety answer",
    text: "If a chat message sounds like an emergency, you see helpline numbers straight away, not an AI reply.",
  },
];

export function TrustSection() {
  return (
    <section id="trust" className="sw-home-section sw-home-trust" aria-labelledby="sw-trust-title" tabIndex={-1}>
      <div className="sw-container sw-home-trust__layout">
        <div className="sw-home-trust__head" data-sw-reveal="rise">
          <p className="sw-eyebrow">Trust and privacy</p>
          <h2 id="sw-trust-title" className="sw-home-h2">
            <span className="sw-line">
              <span>Plain answers about</span>
            </span>{" "}
            <span className="sw-line sw-line--accent" style={cssVars({ "--sw-line": 1 })}>
              <span>
                <em className="sw-home-accent">your data and safety</em>
              </span>
            </span>
          </h2>
        </div>

        <ul className="sw-home-trust__grid" data-sw-reveal="stagger">
          {POINTS.map((point) => (
            <li key={point.title} className="sw-card sw-card--lift sw-home-trust__card">
              <span className="sw-icon-tile" aria-hidden>
                <Icon name={point.icon} size={22} />
              </span>
              <div>
                <h3 className="sw-home-trust__title">{point.title}</h3>
                <p className="sw-home-trust__text">{point.text}</p>
              </div>
            </li>
          ))}
        </ul>

        <p className="sw-home-trust__more" data-sw-reveal="fade">
          <Link href="/about" className="sw-link">
            See what is stored and how to remove it in the Trust Center
            <Icon name="arrow-right" size={16} />
          </Link>
        </p>
      </div>
    </section>
  );
}
