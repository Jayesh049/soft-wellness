"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { isSignedInHint, verifyPlatformSession } from "../../lib/platform-client";
import { CalmLoader } from "../ui/CalmLoader";
import { waitAtLeast } from "../../lib/min-loader";

/** Redirect when no valid platform JWT (client-only). */
export function RequireAuth({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const started = Date.now();
      const authed = await verifyPlatformSession();
      await waitAtLeast(started);
      if (cancelled) return;
      if (!authed) {
        const next = encodeURIComponent(
          typeof window !== "undefined"
            ? window.location.pathname + window.location.search
            : "/platform"
        );
        router.replace(`/login?next=${next}&reason=session`);
        return;
      }
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only gate
  }, []);

  if (!ready) {
    return <CalmLoader overlay label="Checking sign-in…" />;
  }
  return <>{children}</>;
}

/** Redirect away from login/signup only when the session is still valid. */
export function RedirectIfAuthed({ to = "/platform" }: { to?: string }) {
  const router = useRouter();
  const [redirecting, setRedirecting] = useState(false);

  useEffect(() => {
    // Only a browser that signed in before is worth checking (the cookie itself is httpOnly).
    if (!isSignedInHint()) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the session hint lives in browser storage (read after mount) and starts the check this effect runs
    setRedirecting(true);
    void (async () => {
      const started = Date.now();
      const ok = await verifyPlatformSession();
      await waitAtLeast(started);
      if (cancelled) return;
      if (!ok) {
        setRedirecting(false);
        return;
      }
      router.replace(to);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only gate
  }, [to]);

  if (redirecting) {
    return <CalmLoader overlay label="Taking you in…" />;
  }
  return null;
}
