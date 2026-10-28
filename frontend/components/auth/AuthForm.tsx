"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import { AuthTabs } from "./AuthTabs";
import { RedirectIfAuthed } from "./AuthGate";
import { GoogleAuthButton } from "./GoogleAuthButton";
import { MARKETPLACE_ENABLED } from "../../lib/features";
import { safeNextPath as safeNext } from "../../lib/safe-redirect";
import {
  completeAuth,
  loginEmail,
  loginGoogle,
  normalizeAuthResult,
  registerUser,
  type AuthResult,
} from "../../lib/platform-client";
import { Button } from "../ds/Button";
import { Icon } from "../ds/icons";
import { LeafLoader } from "../ui/LeafLoader";
import { PT_DEFAULT_THEME, PT_THEME_STORAGE_KEY, isPtThemeId, type PtThemeId } from "../platform/pt/theme";
import { AuthSplitPanel } from "./AuthSplitPanel";
import { AuthField, AuthPasswordField } from "./AuthSplitField";
import { useAuthEntrance } from "./useAuthEntrance";
// The Doctors & Patients theme tokens (.pt[data-pt=...]); the screen's own rules
// are the auth block of styles/ds/pages/welcome.css.
import "../../styles/pt/pt-core.css";

type Mode = "signin" | "signup";
type Role = "DOCTOR" | "PATIENT";

type Props = {
  /** Fallback when pathname is not /login or /signup (tests / embeds). */
  initialMode?: Mode;
  googleFinish?: boolean;
};

/**
 * Typefaces of the three themes, the same stylesheet URL the platform layout
 * loads (app/platform/layout.tsx), so React loads it once for both. DM Sans,
 * Sage Journal's body face, comes from the root layout.
 */
const PT_FONTS =
  "https://fonts.googleapis.com/css2?family=Albert+Sans:wght@300;400;500;600;700&family=Fraunces:ital,opsz,wght@0,9..144,400;0,9..144,500;0,9..144,600;1,9..144,400&family=Sora:wght@300;400;500;600;700&display=swap";

/* ---- Theme: the platform's stored choice, applied before the first paint ----
 * Sign in and sign up follow the theme the visitor chose for the platform (the
 * value PtThemeProvider stores under PT_THEME_STORAGE_KEY, Nordic Morning until
 * they pick another); the picker lives on the home page and in the platform.
 * Same approach as the home page (components/welcome/home/theme.tsx):
 * - in the browser the stored value is read during render, and a change made
 *   in another tab arrives through the storage event;
 * - the server renders Nordic Morning, so its HTML carries a tiny inline script
 *   that puts the stored theme on the root before the page paints. React never
 *   creates that script in the browser (it would not run there anyway).
 */

function readStoredTheme(): PtThemeId {
  try {
    const raw = localStorage.getItem(PT_THEME_STORAGE_KEY);
    if (isPtThemeId(raw)) return raw;
  } catch {
    /* storage blocked: the default */
  }
  return PT_DEFAULT_THEME;
}

function serverTheme(): PtThemeId {
  return PT_DEFAULT_THEME;
}

function subscribeTheme(onChange: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    // key is null when another tab cleared the storage.
    if (e.key === null || e.key === PT_THEME_STORAGE_KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}

function useStoredPtTheme(): PtThemeId {
  return useSyncExternalStore(subscribeTheme, readStoredTheme, serverTheme);
}

const noopSubscribe = () => () => undefined;

/** True while rendering on the server and while hydrating; false for later client renders. */
function useServerOrHydrating(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => false,
    () => true
  );
}

const STORAGE_KEY_JS = JSON.stringify(PT_THEME_STORAGE_KEY);

/** Puts the stored theme on its parent, the .pt root, while the server HTML is parsed. */
const THEME_BOOT_SCRIPT = `(function(){try{var t=localStorage.getItem(${STORAGE_KEY_JS});if(t==="harbor"||t==="sage"){document.currentScript.parentNode.setAttribute("data-pt",t);}}catch(e){}})();`;

/**
 * The loader water for the theme, the same rule the platform's loader follows
 * (app/layout.tsx, CalmLoader syncNightMode): night water in Deep Harbor, day
 * water in Nordic Morning and Sage Journal, whatever theme the Medical Hub is in.
 */
const LOADER_WATER_SCRIPT = `(function(){var h=false;try{h=localStorage.getItem(${STORAGE_KEY_JS})==="harbor";}catch(e){}var c=document.documentElement.classList;c.toggle("wl-night",h);c.toggle("wl-harbor",h);})();`;

function applyLoaderWater(): void {
  let harbor = false;
  try {
    harbor = localStorage.getItem(PT_THEME_STORAGE_KEY) === "harbor";
  } catch {
    /* storage blocked: Nordic Morning, day water */
  }
  const classes = document.documentElement.classList;
  classes.toggle("wl-night", harbor);
  classes.toggle("wl-harbor", harbor);
}

/**
 * What /login and /signup show until this form renders: the app's Willow
 * loader, painted for the stored Doctors & Patients theme. A production build
 * shows it first on every full load (the form reads the search params, so it
 * renders in the browser), and the head script in app/layout.tsx only picks
 * the theme's water for /platform; the script here runs just before the loader
 * is parsed. A loader rendered in the browser decides its water in its ref
 * callback; the layout effect below runs after that and before the paint.
 */
export function AuthFormFallback() {
  const withBootScript = useServerOrHydrating();
  useLayoutEffect(applyLoaderWater, []);
  return (
    <>
      {withBootScript ? <script dangerouslySetInnerHTML={{ __html: LOADER_WATER_SCRIPT }} /> : null}
      <LeafLoader overlay label="Loading…" />
    </>
  );
}

/** A same-site path from ?next=, or null (see lib/safe-redirect.ts; "/\\evil.com" and friends are refused). */
function safeNextPath(raw: string | null): string | null {
  const safe = safeNext(raw, "");
  return safe || null;
}

export function AuthForm({ initialMode = "signin", googleFinish = false }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();

  const mode: Mode =
    pathname === "/signup" ? "signup" : pathname === "/login" ? "signin" : initialMode;
  const isSignup = mode === "signup";

  // "Join as a doctor" on the home page links to /signup?role=doctor.
  const [role, setRole] = useState<Role>(() =>
    MARKETPLACE_ENABLED && searchParams.get("role") === "doctor" ? "DOCTOR" : "PATIENT"
  );
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [specialty, setSpecialty] = useState("General Physician");
  const [regNo, setRegNo] = useState("");
  const [googleIdToken, setGoogleIdToken] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return sessionStorage.getItem("google_id_token");
  });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [googlePasswordHint, setGooglePasswordHint] = useState(false);

  // Finishing a Google sign-up only happens on /signup. A token left in
  // sessionStorage by an unfinished Google sign-up must not take over /login,
  // or the email and password fields disappear from the sign-in screen.
  const googleRoleFinish =
    isSignup && (googleFinish || searchParams.get("google") === "1" || Boolean(googleIdToken));
  const entrance = useAuthEntrance<HTMLDivElement>();
  const theme = useStoredPtTheme();
  const withBootScript = useServerOrHydrating();

  // Prefill email from ?email= (post-signup redirect) once.
  useEffect(() => {
    const q = searchParams.get("email");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- copies ?email= into a field the user can still edit, so it cannot be derived from the URL
    if (q) setEmail(q);
  }, [searchParams]);

  // Platform gate bounced here when the session cookie was missing or refused.
  useEffect(() => {
    if (searchParams.get("reason") === "session") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- seeds the error line from ?reason=; the next submit clears it, so it cannot be derived from the URL
      setErr("Sign-in did not stick in this browser. Allow cookies for this site, then sign in again.");
    }
  }, [searchParams]);

  useEffect(() => {
    if (!googleRoleFinish) return;
    try {
      const raw = sessionStorage.getItem("google_signup");
      if (!raw) return;
      const g = JSON.parse(raw) as { email: string; name: string };
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reads sessionStorage after mount; the server render has no storage
      setEmail(g.email);
      setName(g.name);
    } catch {
      /* ignore */
    }
  }, [googleRoleFinish]);

  function goSignIn(prefillEmail?: string) {
    const q = new URLSearchParams();
    if (prefillEmail) q.set("email", prefillEmail);
    const next = searchParams.get("next");
    if (next) q.set("next", next);
    const qs = q.toString();
    router.push(qs ? `/login?${qs}` : "/login");
  }

  async function enterApp(result: AuthResult) {
    await completeAuth(result, safeNextPath(searchParams.get("next")));
  }

  async function handleGoogle(idToken: string) {
    setErr("");
    setGooglePasswordHint(false);
    setBusy(true);
    try {
      const raw = await loginGoogle(idToken, isSignup && !googleRoleFinish ? role : undefined, {
        specialty,
        regNo: regNo || "GOOGLE",
      });
      const result = normalizeAuthResult(raw);
      await handleGoogleResult(result, idToken);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : "Google failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleResult(result: AuthResult, idToken: string) {
    if (result.step === "needs_role") {
      sessionStorage.setItem("google_id_token", idToken);
      sessionStorage.setItem(
        "google_signup",
        JSON.stringify({ email: result.email, name: result.name, googleId: result.googleId })
      );
      setGoogleIdToken(idToken);
      setEmail(result.email);
      setName(result.name);
      const next = searchParams.get("next");
      const q = new URLSearchParams({ google: "1" });
      if (next) q.set("next", next);
      router.push(`/signup?${q.toString()}`);
      return;
    }
    sessionStorage.removeItem("google_id_token");
    sessionStorage.removeItem("google_signup");
    if (result.step === "registered") {
      // Duplicate / privacy response: send to sign-in
      goSignIn(result.email);
      return;
    }
    await enterApp(result);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setGooglePasswordHint(false);
    setBusy(true);
    try {
      if (googleIdToken && isSignup) {
        const raw = await loginGoogle(googleIdToken, role, {
          specialty,
          regNo: regNo || "GOOGLE",
        });
        sessionStorage.removeItem("google_id_token");
        sessionStorage.removeItem("google_signup");
        await handleGoogleResult(normalizeAuthResult(raw), googleIdToken);
        return;
      }

      if (isSignup) {
        const raw = await registerUser({
          email: email.trim(),
          password,
          name: name.trim(),
          role,
          ...(role === "DOCTOR" ? { specialty, regNo, experience: 0, hospital: "" } : {}),
        });
        const result = normalizeAuthResult(raw);
        if (result.step === "registered") {
          // Existing account (privacy response): go sign in instead of trapping on success wall
          goSignIn(result.email);
          return;
        }
        await enterApp(result);
        return;
      }

      const raw = await loginEmail(email.trim(), password);
      await enterApp(normalizeAuthResult(raw));
    } catch (ex) {
      const msg = ex instanceof Error ? ex.message : "Request failed";
      const code = ex && typeof ex === "object" && "code" in ex ? String((ex as { code?: string }).code) : "";
      if (code === "GOOGLE_PASSWORD_REQUIRED") {
        setGooglePasswordHint(true);
        setErr(msg);
      } else if (msg.includes("PlatformUser") || msg.includes("does not exist")) {
        setErr("Database tables missing. Run: npm run db:migrate:deploy");
      } else {
        setErr(msg);
      }
    } finally {
      setBusy(false);
    }
  }

  const googleLabel = isSignup ? "Sign up with Google" : "Sign in with Google";
  const primaryLabel = googleRoleFinish
    ? "Complete sign up"
    : isSignup
      ? "Create your account"
      : "Sign in to your dashboard";
  const busyLabel = isSignup ? "Creating account…" : "Signing in…";

  const subtitle = googleRoleFinish
    ? MARKETPLACE_ENABLED
      ? "Choose how you will use Soft Wellness to finish."
      : "Finish creating your account."
    : isSignup
      ? MARKETPLACE_ENABLED
        ? "Join as a patient or a doctor in a few steps."
        : "Create your patient account to get started."
      : "Sign in to your account to continue";

  // Cross links keep ?next= the same way the tabs do.
  const next = searchParams.get("next");
  const withNext = (href: string) => (next ? `${href}?next=${encodeURIComponent(next)}` : href);

  return (
    // suppressHydrationWarning: the boot script may already have set data-pt;
    // React leaves it while hydrating and then renders the same stored value.
    <div
      ref={entrance.ref}
      className={entrance.animate ? "pt sw-auth" : "pt sw-auth sw-auth--still"}
      data-pt={theme}
      suppressHydrationWarning
    >
      {withBootScript ? <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} /> : null}
      <link rel="stylesheet" href={PT_FONTS} precedence="default" />
      <RedirectIfAuthed to={safeNextPath(searchParams.get("next")) ?? "/platform"} />
      <AuthSplitPanel />

      <main
        id="main"
        className="sw-auth__main sw-enter sw-enter--right"
        style={{ "--sw-enter-delay": "100ms", "--sw-i": 0 } as CSSProperties}
      >
        <div className="sw-auth__column">
          <Link href="/" className="sw-auth__back">
            <Icon name="arrow-left" size={16} />
            Back to home
          </Link>

          <div className="sw-auth__head sw-enter-group" style={{ "--sw-enter-delay": "220ms" } as CSSProperties}>
            <h1 className="sw-auth__title">{isSignup ? "Create account" : "Welcome back"}</h1>
            <p className="sw-auth__subtitle">{subtitle}</p>
          </div>

          {!googleRoleFinish ? <AuthTabs /> : null}

          {err ? (
            <div className="auth-err" role="alert" data-sw-motion>
              <Icon name="circle-alert" size={18} />
              <span>{err}</span>
            </div>
          ) : null}
          {googlePasswordHint ? (
            <div className="sw-auth__notice">
              <p className="sw-auth__notice-title">Google account</p>
              <p className="sw-auth__notice-body">
                Use <strong>Sign in with Google</strong> for this email. After you&apos;re in, open{" "}
                <strong>Settings</strong> to set or reset an email password.
              </p>
            </div>
          ) : null}

          {/* Doctor accounts are a marketplace feature; new sign-ups are patients while it is parked. */}
          {MARKETPLACE_ENABLED && (isSignup || googleRoleFinish) && (
            <div className="sw-auth__roles" role="group" aria-label="Account type">
              <button
                type="button"
                className={`auth-role-btn${role === "PATIENT" ? " on" : ""}`}
                aria-pressed={role === "PATIENT"}
                onClick={() => setRole("PATIENT")}
              >
                <Icon name="user-round" size={16} />
                Patient
              </button>
              <button
                type="button"
                className={`auth-role-btn${role === "DOCTOR" ? " on" : ""}`}
                aria-pressed={role === "DOCTOR"}
                onClick={() => setRole("DOCTOR")}
              >
                <Icon name="stethoscope" size={16} />
                Doctor
              </button>
            </div>
          )}

          {!googleRoleFinish ? (
            <>
              <GoogleAuthButton
                label={googleLabel}
                mode={isSignup ? "signup" : "signin"}
                onSuccess={handleGoogle}
                onError={setErr}
                disabled={busy}
              />
              <div className="sw-auth__divider">or use email</div>
            </>
          ) : (
            <p className="sw-auth__google-finish">
              Finish Google sign-up for <strong>{email}</strong>
            </p>
          )}

          <form onSubmit={handleSubmit} className="sw-auth__form">
            <div className="sw-auth__fields">
              {isSignup && !googleRoleFinish ? (
                <AuthField
                  id="auth-name"
                  label="Full name"
                  icon="user"
                  placeholder="Your full name"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              ) : null}

              {!googleRoleFinish ? (
                <>
                  <AuthField
                    id="auth-email"
                    label="Email"
                    icon="mail"
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                  <AuthPasswordField
                    id="auth-password"
                    label="Password"
                    autoComplete={isSignup ? "new-password" : "current-password"}
                    placeholder={isSignup ? "At least 8 characters" : "Your password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required={!googleRoleFinish}
                    minLength={isSignup ? 8 : undefined}
                    hint={isSignup ? "Use 8 or more characters." : undefined}
                  />
                </>
              ) : null}

              {(isSignup || googleRoleFinish) && role === "DOCTOR" ? (
                <>
                  <AuthField
                    id="auth-specialty"
                    label="Specialty"
                    icon="stethoscope"
                    value={specialty}
                    onChange={(e) => setSpecialty(e.target.value)}
                  />
                  <AuthField
                    id="auth-regno"
                    label="Registration no."
                    icon="id-card"
                    placeholder="Medical council registration number"
                    value={regNo}
                    onChange={(e) => setRegNo(e.target.value)}
                  />
                </>
              ) : null}
            </div>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              block
              iconRight="arrow-right"
              loading={busy}
              loadingLabel={busyLabel}
              className="sw-auth__submit"
            >
              {primaryLabel}
            </Button>
          </form>

          {googleRoleFinish ? (
            <div className="sw-auth__google-alt">
              <GoogleAuthButton
                label="Sign up with Google"
                mode="signup"
                onSuccess={handleGoogle}
                onError={setErr}
                disabled={busy}
              />
            </div>
          ) : null}

          <p className="sw-auth__foot">
            {isSignup ? (
              <>
                Already have an account?{" "}
                <Link href={withNext("/login")} className="sw-auth__link">
                  Sign in
                </Link>
              </>
            ) : (
              <>
                New here?{" "}
                <Link href={withNext("/signup")} className="sw-auth__link">
                  Create an account
                </Link>
              </>
            )}
          </p>

          <p className="sw-auth__secure">
            <Icon name="shield-check" size={14} />
            <span>Secure access: your session is kept in httpOnly cookies.</span>
          </p>
        </div>
      </main>
    </div>
  );
}
