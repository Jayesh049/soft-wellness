import Link from "next/link";
import type { CSSProperties } from "react";
import { Icon, type IconName } from "../ds/icons";
import { MARKETPLACE_ENABLED } from "../../lib/features";

type Feature = { icon: IconName; title: string; caption: string };

// Feature cards, not statistics: nothing here is a count, a rating or a claim we cannot show.
const FEATURES: readonly Feature[] = MARKETPLACE_ENABLED
  ? [
      { icon: "calendar-check", title: "Book a visit", caption: "Pick a doctor and a time" },
      { icon: "message-circle", title: "Message your care team", caption: "Questions between visits" },
      { icon: "shield-check", title: "Honest AI checks", caption: "Only held-out results shown" },
    ]
  : [
      { icon: "bell", title: "Reminders", caption: "Medicines and check-ups on time" },
      { icon: "file-search", title: "Report analyzer", caption: "Lab reports explained" },
      { icon: "shield-check", title: "Honest AI checks", caption: "Only held-out results shown" },
    ];

const LEDE = MARKETPLACE_ENABLED
  ? "Book visits, message your care team and keep reminders and records in one calm place, for patients and the doctors who look after them."
  : "Keep reminders, records and your health space in one calm place.";

/** Inline custom properties (stagger index and delays used by ds/pages/welcome.css). */
function vars(v: Record<string, string | number>): CSSProperties {
  return v as CSSProperties;
}

/**
 * Left half of the split sign-in and sign-up screens: brand, a three-line
 * headline, three feature cards and a short true note about sessions and
 * emergencies. Decorative circles are hidden from assistive tech. Its colours
 * come from the theme on the .pt root (the theme's darkest surface with its
 * accent); see the auth block of styles/ds/pages/welcome.css.
 */
export function AuthSplitPanel() {
  return (
    <aside
      className="sw-auth__panel sw-enter sw-enter--left"
      aria-label="About Soft Wellness"
      style={vars({ "--sw-enter-delay": "0ms", "--sw-i": 0 })}
    >
      <div className="sw-auth__glow" aria-hidden>
        <span className="sw-orb sw-auth__orb sw-auth__orb--tl" />
        <span className="sw-orb sw-orb--b sw-auth__orb sw-auth__orb--br" />
      </div>

      <div className="sw-auth__panel-inner" style={vars({ "--sw-enter-delay": "200ms", "--sw-stagger": "90ms" })}>
        <Link href="/" className="sw-brand sw-auth__brand sw-enter" aria-label="Soft Wellness home" style={vars({ "--sw-i": 0 })}>
          <span className="sw-brand__mark" aria-hidden>
            <Icon name="heart-pulse" size={22} strokeWidth={2} />
          </span>
          <span className="sw-brand__text">
            <span className="sw-brand__name">Soft Wellness</span>
            <span className="sw-brand__sub">Doctors &amp; Patients</span>
          </span>
        </Link>

        <div className="sw-auth__intro">
          <p className="sw-auth__headline">
            <span className="sw-line" style={vars({ "--sw-line": 0 })}>
              <span>Care that</span>
            </span>{" "}
            <span className="sw-line sw-auth__accent" style={vars({ "--sw-line": 1 })}>
              <span>stays close</span>
            </span>{" "}
            <span className="sw-line" style={vars({ "--sw-line": 2 })}>
              <span>between visits.</span>
            </span>
          </p>
          <p className="sw-auth__lede sw-enter" style={vars({ "--sw-i": 3 })}>
            {LEDE}
          </p>
        </div>

        <div className="sw-auth__extras">
          <ul className="sw-auth__features sw-enter-group" style={vars({ "--sw-enter-delay": "520ms", "--sw-i": 0 })}>
            {FEATURES.map((f) => (
              <li key={f.title} className="sw-auth__feature">
                <Icon name={f.icon} size={20} className="sw-auth__feature-icon" />
                <p className="sw-auth__feature-title">{f.title}</p>
                <p className="sw-auth__feature-caption">{f.caption}</p>
              </li>
            ))}
          </ul>
          <p className="sw-auth__note sw-enter" style={vars({ "--sw-i": 7 })}>
            <Icon name="shield-check" size={14} />
            <span>Sessions stay in httpOnly cookies. Not for emergencies: call 112.</span>
          </p>
        </div>
      </div>
    </aside>
  );
}
