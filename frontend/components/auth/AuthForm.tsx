"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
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
import { LeafLogo } from "../platform/botany/LeafProps";

type Mode = "signin" | "signup";
type Role = "DOCTOR" | "PATIENT";

type Props = {
  /** Fallback when pathname is not /login or /signup (tests / embeds). */
  initialMode?: Mode;
  googleFinish?: boolean;
};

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

  const [role, setRole] = useState<Role>("PATIENT");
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

  const googleRoleFinish =
    googleFinish ||
    searchParams.get("google") === "1" ||
    Boolean(googleIdToken);

  // Prefill email from ?email= (post-signup redirect) once.
  useEffect(() => {
    const q = searchParams.get("email");
    if (q) setEmail(q);
  }, [searchParams]);

  // Platform gate bounced here when the session cookie was missing or refused.
  useEffect(() => {
    if (searchParams.get("reason") === "session") {
      setErr("Sign-in did not stick in this browser. Allow cookies for this site, then sign in again.");
    }
  }, [searchParams]);

  useEffect(() => {
    if (!googleRoleFinish) return;
    try {
      const raw = sessionStorage.getItem("google_signup");
      if (!raw) return;
      const g = JSON.parse(raw) as { email: string; name: string };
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
      // Duplicate / privacy response — send to sign-in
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
          // Existing account (privacy response) — go sign in instead of trapping on success wall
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
        setErr("Database tables missing — run: npm run db:migrate:deploy");
      } else {
        setErr(msg);
      }
    } finally {
      setBusy(false);
    }
  }

  const googleLabel = isSignup ? "Sign up with Google" : "Sign in with Google";
  const primaryLabel = busy
    ? isSignup
      ? "Creating account…"
      : "Signing in…"
    : googleRoleFinish
      ? "Complete sign up"
      : isSignup
        ? "Sign up"
        : "Sign in";

  return (
    <div className="auth-root sw-auth-botany">
      <RedirectIfAuthed to={safeNextPath(searchParams.get("next")) ?? "/platform"} />
      <div className="auth-card">
        <div className="auth-logo">
          <div className="auth-logo-mark" aria-hidden>
            <LeafLogo size={48} />
          </div>
          <p className="auth-kick">Soft Wellness</p>
          <h1>{isSignup ? "Create account" : "Welcome back"}</h1>
          <p>
            {MARKETPLACE_ENABLED
              ? "Doctor & patient platform · sign in with your registered account"
              : "Your health companion · sign in with your registered account"}
          </p>
        </div>

        {!googleRoleFinish ? <AuthTabs /> : null}

        {err ? <div className="auth-err">{err}</div> : null}
        {googlePasswordHint ? (
          <div className="auth-success" style={{ marginBottom: 14 }}>
            <p className="auth-success-title">Google account</p>
            <p className="auth-success-body">
              Use <strong>Sign in with Google</strong> for this email. After you&apos;re in, open{" "}
              <strong>Settings</strong> to set or reset an email password.
            </p>
          </div>
        ) : null}

        {/* Doctor accounts are a marketplace feature; new sign-ups are patients while it is parked. */}
        {MARKETPLACE_ENABLED && (isSignup || googleRoleFinish) && (
          <div className="auth-role-toggle">
            <button
              type="button"
              className={`auth-role-btn${role === "PATIENT" ? " on" : ""}`}
              onClick={() => setRole("PATIENT")}
            >
              Patient
            </button>
            <button
              type="button"
              className={`auth-role-btn${role === "DOCTOR" ? " on" : ""}`}
              onClick={() => setRole("DOCTOR")}
            >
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
            <div className="auth-divider">or use email</div>
          </>
        ) : (
          <p className="auth-google-finish">
            Finish Google sign-up for <strong>{email}</strong>
          </p>
        )}

        <form onSubmit={handleSubmit}>
          {isSignup && !googleRoleFinish ? (
            <div className="auth-field">
              <label className="auth-label" htmlFor="auth-name">
                Full name
              </label>
              <input
                id="auth-name"
                className="auth-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
          ) : null}

          {!googleRoleFinish ? (
            <>
              <div className="auth-field">
                <label className="auth-label" htmlFor="auth-email">
                  Email
                </label>
                <input
                  id="auth-email"
                  className="auth-input"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <div className="auth-field">
                <label className="auth-label" htmlFor="auth-password">
                  Password
                </label>
                <input
                  id="auth-password"
                  className="auth-input"
                  type="password"
                  autoComplete={isSignup ? "new-password" : "current-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required={!googleRoleFinish}
                  minLength={isSignup ? 8 : undefined}
                />
              </div>
            </>
          ) : null}

          {(isSignup || googleRoleFinish) && role === "DOCTOR" ? (
            <>
              <div className="auth-field">
                <label className="auth-label" htmlFor="auth-specialty">
                  Specialty
                </label>
                <input
                  id="auth-specialty"
                  className="auth-input"
                  value={specialty}
                  onChange={(e) => setSpecialty(e.target.value)}
                />
              </div>
              <div className="auth-field">
                <label className="auth-label" htmlFor="auth-regno">
                  Registration no.
                </label>
                <input
                  id="auth-regno"
                  className="auth-input"
                  value={regNo}
                  onChange={(e) => setRegNo(e.target.value)}
                />
              </div>
            </>
          ) : null}

          <button className="auth-btn" type="submit" disabled={busy}>
            {primaryLabel}
          </button>
        </form>

        {googleRoleFinish ? (
          <GoogleAuthButton
            label="Sign up with Google"
            mode="signup"
            onSuccess={handleGoogle}
            onError={setErr}
            disabled={busy}
          />
        ) : null}

        <p className="auth-foot">
          {isSignup ? (
            <>
              Already have an account? <Link href="/login">Sign in</Link>
            </>
          ) : (
            <>
              New here? <Link href="/signup">Sign up</Link>
            </>
          )}
        </p>
      </div>
    </div>
  );
}
