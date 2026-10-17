"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "../../ds/Button";
import { Icon } from "../../ds/icons";
import { useHomeSession, type HomeSessionState } from "./session";

/**
 * The sign-in / sign-up actions on the home page, swapped for "Open your
 * dashboard" once the session is confirmed. While a stored hint is being
 * checked the signed-out set stays in place but invisible (aria-busy), then
 * the final set fades in, so nothing flashes the wrong way. Both sets in one
 * placement have the same shape (same buttons, same browse line), so nothing
 * below them moves when the swap happens.
 */
export type ActionsPlacement = "header" | "menu" | "hero" | "steps" | "doctors" | "cta";

function useActionsState(): { session: HomeSessionState; dataState: "checking" | "ready"; busy: true | undefined } {
  const session = useHomeSession();
  const checking = session === "checking";
  return { session, dataState: checking ? "checking" : "ready", busy: checking || undefined };
}

function Wrap({ className, children }: { className?: string; children: ReactNode }) {
  const { dataState, busy } = useActionsState();
  return (
    <div className={className ? `sw-home-actions ${className}` : "sw-home-actions"} data-state={dataState} aria-busy={busy}>
      {children}
    </div>
  );
}

export function AuthActions({
  placement,
  className,
  onNavigate,
}: {
  placement: ActionsPlacement;
  className?: string;
  /** Called when one of the actions is followed (the mobile menu closes itself). */
  onNavigate?: () => void;
}) {
  const { session } = useActionsState();
  const signedIn = session === "in";

  switch (placement) {
    case "header":
      return (
        <Wrap className={className}>
          {signedIn ? (
            <Button variant="primary" size="sm" href="/platform" iconRight="arrow-right">
              Open your dashboard
            </Button>
          ) : (
            <>
              <Button variant="ghost" size="sm" href="/login">
                Sign in
              </Button>
              <Button variant="primary" size="sm" href="/signup">
                Create account
              </Button>
            </>
          )}
        </Wrap>
      );

    case "menu":
      return (
        <Wrap className={className}>
          {signedIn ? (
            <Button variant="primary" block href="/platform" iconRight="arrow-right" onClick={onNavigate}>
              Open your dashboard
            </Button>
          ) : (
            <>
              <Button variant="secondary" block href="/login" onClick={onNavigate}>
                Sign in
              </Button>
              <Button variant="primary" block href="/signup" onClick={onNavigate}>
                Create account
              </Button>
            </>
          )}
        </Wrap>
      );

    case "hero":
      return (
        <Wrap className={className}>
          <div className="sw-home-btn-row">
            {/* Labels kept short so both pairs fit on one row from 480px up, where the row stops stacking. */}
            {signedIn ? (
              <>
                <Button variant="primary" size="lg" href="/platform" iconRight="arrow-right">
                  Open your dashboard
                </Button>
                <Button variant="secondary" size="lg" href="/hub">
                  Medical Hub
                </Button>
              </>
            ) : (
              <>
                <Button variant="primary" size="lg" href="/signup" iconRight="arrow-right">
                  Create an account
                </Button>
                <Button variant="secondary" size="lg" href="/login">
                  Sign in
                </Button>
              </>
            )}
          </div>
          {/* One line in both states (no wider than the signed-out line), so nothing below moves. */}
          <p className="sw-home-hero__browse">
            {signedIn ? (
              <Link href="/report" className="sw-link">
                Have a lab report? Try the Analyzer
                <Icon name="arrow-right" size={16} />
              </Link>
            ) : (
              <Link href="/hub" className="sw-link">
                Just looking? Explore the Medical Hub
                <Icon name="arrow-right" size={16} />
              </Link>
            )}
          </p>
        </Wrap>
      );

    case "steps":
      return (
        <Wrap className={className}>
          {signedIn ? (
            <Button variant="primary" href="/platform" iconRight="arrow-right">
              Open your dashboard
            </Button>
          ) : (
            <Button variant="primary" href="/signup" iconRight="arrow-right">
              Create an account
            </Button>
          )}
        </Wrap>
      );

    case "doctors":
      // Signed-in people already have an account, so the join button becomes the way back in.
      return (
        <Wrap className={className}>
          {signedIn ? (
            <Button variant="secondary" href="/platform" iconRight="arrow-right">
              Open your dashboard
            </Button>
          ) : (
            <Button variant="secondary" href="/signup?role=doctor" iconRight="arrow-right">
              Join as a doctor
            </Button>
          )}
        </Wrap>
      );

    case "cta":
      return (
        <Wrap className={className}>
          <div className="sw-home-btn-row">
            {signedIn ? (
              <>
                <Button variant="primary" size="lg" href="/platform" iconRight="arrow-right">
                  Open your dashboard
                </Button>
                <Button variant="secondary" size="lg" href="/hub">
                  Explore the Medical Hub
                </Button>
              </>
            ) : (
              <>
                <Button variant="primary" size="lg" href="/signup" iconRight="arrow-right">
                  Create an account
                </Button>
                <Button variant="secondary" size="lg" href="/login">
                  Sign in
                </Button>
              </>
            )}
          </div>
        </Wrap>
      );

    default:
      return null;
  }
}

/**
 * The sentence above the closing actions, matched to them: sign-up wording for
 * visitors, "pick up where you left off" once a session is confirmed. It fades
 * with the actions, so it never shows the wrong wording first.
 */
export function ClosingCtaText({ className }: { className?: string }) {
  const { session, dataState, busy } = useActionsState();
  return (
    <p className={className ? `sw-home-actions ${className}` : "sw-home-actions"} data-state={dataState} aria-busy={busy}>
      {session === "in"
        ? "Pick up where you left off, or look around the Medical Hub. Your care, at your own pace."
        : "Create an account, or look around the Medical Hub first. Your care, at your own pace."}
    </p>
  );
}

/** The "Your account" list in the footer. */
export function FooterAccountLinks({ labelledBy }: { labelledBy: string }) {
  const { session, dataState, busy } = useActionsState();
  return (
    <ul className="sw-home-footer__links sw-home-actions" aria-labelledby={labelledBy} data-state={dataState} aria-busy={busy}>
      {session === "in" ? (
        <li>
          <Link href="/platform">Open your dashboard</Link>
        </li>
      ) : (
        <>
          <li>
            <Link href="/login">Sign in</Link>
          </li>
          <li>
            <Link href="/signup">Create account</Link>
          </li>
        </>
      )}
    </ul>
  );
}
