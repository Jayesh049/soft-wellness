import Link from "next/link";
import { Button } from "../../ds/Button";
import { Icon, type IconName } from "../../ds/icons";
import { cssVars } from "./css-vars";

const CHECKS: { icon: IconName; title: string; text: string }[] = [
  { icon: "scan-search", title: "Held-out testing", text: "Accuracy comes from test data kept apart from training." },
  {
    icon: "shield-check",
    title: "Leak and duplicate checks",
    text: "If test data overlaps training data, the model is not shown as accurate.",
  },
  {
    icon: "circle-alert",
    title: "Clear when it cannot help",
    text: "Withdrawn or untested models say so plainly instead of guessing.",
  },
];

/** No figures here on purpose: the Medical Hub shows each model's own tested results. */
export function HonestAi() {
  return (
    <section id="honest-ai" className="sw-home-section sw-home-ai sw-on-dark" aria-labelledby="sw-ai-title" tabIndex={-1}>
      {/* Circle colours are theme accent tints, set per data-orb in welcome.css. */}
      <span className="sw-orb" aria-hidden style={cssVars({ "--sw-orb-size": "360px", "--sw-orb-blur": "48px" })} data-orb="ai-a" />
      <span className="sw-orb sw-orb--b" aria-hidden style={cssVars({ "--sw-orb-size": "300px", "--sw-orb-blur": "48px" })} data-orb="ai-b" />

      <div className="sw-container sw-home-ai__grid">
        <div className="sw-home-ai__copy" data-sw-reveal="rise">
          <p className="sw-eyebrow">Honest AI</p>
          <h2 id="sw-ai-title" className="sw-home-h2">
            <span className="sw-line">
              <span>AI that says</span>
            </span>{" "}
            <span className="sw-line sw-line--accent" style={cssVars({ "--sw-line": 1 })}>
              <span>
                <em className="sw-home-accent">what it does not know.</em>
              </span>
            </span>
          </h2>
          <p className="sw-home-ai__lead">
            The Medical Hub shows each disease model with how it was tested. A model shows an accuracy figure only when it was
            measured on held-out data it never trained on and it passes our checks. A model that fails a check is withdrawn and
            says so instead of answering.
          </p>
          <div className="sw-home-ai__actions">
            <Button variant="primary" href="/hub" iconRight="arrow-right">
              Explore the Medical Hub
            </Button>
            <Link href="/about#models" className="sw-link">
              How models are evaluated
              <Icon name="arrow-right" size={16} />
            </Link>
          </div>
          <p className="sw-home-ai__fine">Results are for learning and do not replace a doctor.</p>
        </div>

        <ul className="sw-home-ai__list" data-sw-reveal="stagger">
          {CHECKS.map((item) => (
            <li key={item.title} className="sw-card sw-card--glass sw-card--lift sw-home-check">
              <span className="sw-icon-tile" aria-hidden>
                <Icon name={item.icon} size={22} />
                {/* A check mark that draws itself once the card is revealed (stroke-dashoffset, welcome.css). */}
                <svg className="sw-home-tick" viewBox="0 0 20 20" width={20} height={20} focusable="false">
                  <circle cx="10" cy="10" r="9" />
                  <path d="M6 10.4 8.7 13.1 14.2 7.4" pathLength={1} />
                </svg>
              </span>
              <div>
                <h3 className="sw-home-check__title">{item.title}</h3>
                <p className="sw-home-check__text">{item.text}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
