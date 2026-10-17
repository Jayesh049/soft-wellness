import { Icon, type IconName } from "../../ds/icons";
import { AuthActions } from "./AuthActions";
import { cssVars } from "./css-vars";

const CARDS: { icon: IconName; title: string; text: string }[] = [
  { icon: "calendar-check", title: "Appointments", text: "See requests and accept the visits that fit your day." },
  { icon: "users-round", title: "Patients", text: "Everyone you care for, in one list." },
  { icon: "message-circle", title: "Messages", text: "Reply to patients from one inbox." },
  { icon: "chart-line", title: "Earnings", text: "See what visits have earned. Test payments never count as money." },
];

/** Rendered only when the doctor marketplace is on (see app/page.tsx). */
export function ForDoctors() {
  return (
    <section id="for-doctors" className="sw-home-section sw-home-doctors" aria-labelledby="sw-doctors-title" tabIndex={-1}>
      <div className="sw-container">
        <div className="sw-home-center-head" data-sw-reveal="rise">
          <p className="sw-eyebrow">For doctors</p>
          <h2 id="sw-doctors-title" className="sw-home-h2">
            <span className="sw-line">
              <span>A quieter way</span>
            </span>{" "}
            <span className="sw-line sw-line--accent" style={cssVars({ "--sw-line": 1 })}>
              <span>
                <em className="sw-home-accent">to run your practice</em>
              </span>
            </span>
          </h2>
          <p className="sw-home-lead">
            Appointments, patients, messages and earnings side by side, so you spend less time switching screens and more time
            with the person in front of you.
          </p>
        </div>

        <ul className="sw-home-doctors__grid" data-sw-reveal="stagger">
          {CARDS.map((card) => (
            <li key={card.title} className="sw-card sw-card--lift sw-home-feature">
              <span className="sw-icon-tile" aria-hidden>
                <Icon name={card.icon} size={22} />
              </span>
              <h3 className="sw-home-feature__title">{card.title}</h3>
              <p className="sw-home-feature__text">{card.text}</p>
            </li>
          ))}
        </ul>

        <AuthActions placement="doctors" className="sw-home-doctors__cta" />
      </div>
    </section>
  );
}
