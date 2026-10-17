import { Icon, type IconName } from "../../ds/icons";
import { AuthActions } from "./AuthActions";
import { cssVars } from "./css-vars";

const INSIDE: { icon: IconName; title: string; text: string }[] = [
  { icon: "calendar-check", title: "Book a visit", text: "Choose a doctor and a time that suits you." },
  { icon: "message-circle-heart", title: "Message your care team", text: "Ask questions between visits." },
  { icon: "bell", title: "Reminders and records", text: "Medicines, check-ups and reports in one place." },
];

/**
 * Decorative preview cards that float around the panel (aria-hidden): the
 * kinds of notice the app shows, in a few words, never a number, a name or a
 * figure. Placed per data-chip in welcome.css; the third one sits out on phones.
 */
const CHIPS: { id: string; icon: IconName; text: string }[] = [
  { id: "visit", icon: "calendar-check", text: "Visit booked" },
  { id: "message", icon: "message-circle", text: "New message" },
  { id: "reminder", icon: "bell", text: "Reminder set" },
];

export function HomeHero() {
  return (
    <section className="sw-home-hero" aria-labelledby="sw-hero-title">
      {/* Circle colours are theme accent tints, set per data-orb in welcome.css. */}
      <span className="sw-orb" aria-hidden style={cssVars({ "--sw-orb-size": "300px", "--sw-orb-blur": "48px" })} data-orb="hero-a" />
      <span className="sw-orb sw-orb--b" aria-hidden style={cssVars({ "--sw-orb-size": "260px", "--sw-orb-blur": "56px" })} data-orb="hero-b" />

      <div className="sw-container sw-home-hero__grid">
        <div className="sw-home-hero__copy sw-enter-group">
          <p className="sw-pill">
            <span className="sw-dot" aria-hidden />
            Doctors and patients, together
          </p>

          <h1 id="sw-hero-title" className="sw-home-hero__title">
            <span className="sw-line" style={cssVars({ "--sw-line": 0 })}>
              <span>One calm place</span>
            </span>{" "}
            <span className="sw-line sw-line--accent" style={cssVars({ "--sw-line": 1 })}>
              <span>
                <em className="sw-home-accent">for patients</em>
              </span>
            </span>{" "}
            <span className="sw-line" style={cssVars({ "--sw-line": 2 })}>
              <span>and their doctors.</span>
            </span>
          </h1>

          <p className="sw-home-hero__lead">
            Book a visit, message your care team, see your invoices and keep reminders and health records together. Doctors get
            one tidy view of appointments, patients, messages and earnings.
          </p>

          {/* The entrance is on the two buttons and the link, one after another (welcome.css); the wrapper stays
              still. The actions block between them (.sw-home-actions) keeps its own fade after the session check,
              so no entrance animation may set its opacity. */}
          <div className="sw-home-hero__cta">
            <AuthActions placement="hero" />
          </div>

          <p className="sw-home-hero__note">
            <Icon name="triangle-alert" size={15} />
            <span>Not for emergencies. If someone may be in danger, call 112.</span>
          </p>
        </div>

        {/* The stage holds the panel and the preview cards floating around it, so they can overhang its edges. */}
        <div className="sw-home-stage">
          <div className="sw-home-panel sw-on-dark sw-enter sw-enter--scale" style={cssVars({ "--sw-enter-delay": "450ms" })}>
            <span className="sw-orb" aria-hidden style={cssVars({ "--sw-orb-size": "240px", "--sw-orb-blur": "44px" })} data-orb="panel-a" />
            <span className="sw-orb sw-orb--b" aria-hidden style={cssVars({ "--sw-orb-size": "280px", "--sw-orb-blur": "52px" })} data-orb="panel-b" />

            <div className="sw-home-panel__body">
              <p className="sw-eyebrow">Inside Soft Wellness</p>
              <ul className="sw-home-panel__list">
                {INSIDE.map((row, i) => (
                  <li key={row.title} className="sw-card sw-card--glass sw-home-panel__row" data-sw-motion style={cssVars({ "--sw-row": i })}>
                    <span className="sw-icon-tile" aria-hidden data-sw-motion>
                      <Icon name={row.icon} size={22} />
                    </span>
                    <span className="sw-home-panel__text">
                      <span className="sw-home-panel__title">{row.title}</span>
                      <span className="sw-home-panel__caption">{row.text}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="sw-home-panel__foot">
                <Icon name="shield-check" size={14} />
                {/* True in every payments mode (sandbox, test, off, live); see components/platform/payments.ts. */}
                <span>Billing always says how an invoice is paid. Test payments are labelled, and no money moves for them.</span>
              </p>
            </div>
          </div>

          <div className="sw-home-chips" aria-hidden>
            {CHIPS.map((chip, i) => (
              <span key={chip.id} className="sw-home-chip" data-chip={chip.id} data-sw-motion style={cssVars({ "--sw-chip": i })}>
                <span className="sw-home-chip__icon">
                  <Icon name={chip.icon} size={15} />
                </span>
                {chip.text}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
