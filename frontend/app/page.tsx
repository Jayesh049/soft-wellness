"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { verifyPlatformSession } from "../lib/platform-client";
import { CalmLoader } from "../components/ui/CalmLoader";
import { waitAtLeast } from "../lib/min-loader";

/** Entry: valid session → platform; otherwise → login (never trust a stale JWT alone). */
export default function RootPage() {
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const started = Date.now();
      const ok = await verifyPlatformSession();
      const target = ok ? "/platform" : "/login";
      await waitAtLeast(started);
      if (cancelled) return;
      router.replace(target);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only redirect
  }, []);

  return <CalmLoader overlay label="Redirecting…" />;
}
