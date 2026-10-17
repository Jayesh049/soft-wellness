import { AuthActions, ClosingCtaText } from "./AuthActions";
import { cssVars } from "./css-vars";

export function ClosingCta() {
  return (
    <section className="sw-home-closing" aria-labelledby="sw-closing-title">
      <div className="sw-container">
        <div className="sw-home-cta" data-sw-reveal="scale">
          {/* A light accent wash in every theme, so the theme ink and the usual buttons sit on it.
              Circle colours are theme tints, set per data-orb in welcome.css. */}
          <span className="sw-orb" aria-hidden style={cssVars({ "--sw-orb-size": "320px", "--sw-orb-blur": "48px" })} data-orb="cta-a" />
          <span className="sw-orb sw-orb--b" aria-hidden style={cssVars({ "--sw-orb-size": "300px", "--sw-orb-blur": "52px" })} data-orb="cta-b" />
          {/* Once the panel is revealed, its title line, its sentence and each button arrive in turn (welcome.css).
              The sentence and the buttons keep their own fade after the session check (.sw-home-actions), so the
              sentence's entrance is on a wrapper and the buttons' on the buttons themselves. */}
          <div className="sw-home-cta__body">
            <h2 id="sw-closing-title" className="sw-home-h2 sw-home-cta__title">
              <span className="sw-line">
                <span>Ready when you are.</span>
              </span>
            </h2>
            <div className="sw-home-cta__lead">
              <ClosingCtaText className="sw-home-cta__text" />
            </div>
            <AuthActions placement="cta" className="sw-home-cta__actions" />
          </div>
        </div>
      </div>
    </section>
  );
}
