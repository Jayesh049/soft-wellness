import { AuthActions } from "./AuthActions";
import { cssVars } from "./css-vars";

const STEPS: { label: string; title: string; text: string }[] = [
  { label: "01", title: "Create your account", text: "Sign up as a patient with your email or with Google." },
  {
    label: "02",
    title: "Find a doctor and book",
    text: "Browse your care team, pick a doctor and choose a time. The visit then shows in your appointments.",
  },
  {
    label: "03",
    title: "Talk between visits",
    text: "Message your care team when a question comes up, and keep the conversation in one place.",
  },
  { label: "04", title: "Stay on track", text: "Set reminders, keep your health records together and see every invoice clearly." },
];

export function HowItWorks() {
  return (
    <section id="how-it-works" className="sw-home-section sw-home-steps" aria-labelledby="sw-steps-title" tabIndex={-1}>
      <div className="sw-container sw-home-steps__grid">
        <div className="sw-home-steps__intro" data-sw-reveal="rise">
          <p className="sw-eyebrow">For patients</p>
          {/* Each line rises out of its mask as the block is revealed (welcome.css, "Section headings"). */}
          <h2 id="sw-steps-title" className="sw-home-h2">
            <span className="sw-line">
              <span>From first visit</span>
            </span>{" "}
            <span className="sw-line sw-line--accent" style={cssVars({ "--sw-line": 1 })}>
              <span>
                <em className="sw-home-accent">to follow-up care</em>
              </span>
            </span>
          </h2>
          <p className="sw-home-steps__lead">Four simple steps from signing up to staying on track. Add details only when you are ready.</p>
          <AuthActions placement="steps" className="sw-home-steps__cta" />
        </div>

        <ol className="sw-home-steps__list" data-sw-reveal="stagger" style={cssVars({ "--sw-stagger-card": "120ms" })}>
          {STEPS.map((step) => (
            <li key={step.label} className="sw-home-step">
              <span className="sw-home-step__num" aria-hidden>
                {step.label}
              </span>
              <div className="sw-home-step__body">
                <h3 className="sw-home-step__title">{step.title}</h3>
                <p className="sw-home-step__text">{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
