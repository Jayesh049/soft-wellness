"use client";

import { useEffect } from "react";

export default function AppError({
  error,
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[app error]", error);
  }, [error]);

  const msg = error?.message?.trim();
  const looksDown =
    /ECONNREFUSED|fetch failed|network|Failed to fetch|database|Can't reach/i.test(
      msg || ""
    );

  return (
    <main className="aa-system-status" role="alert">
      <div className="aa-system-status-card">
        <p className="aa-system-status-kicker">Agents Assemble</p>
        <h1>{looksDown ? "System is down" : "Something went wrong"}</h1>
        <p className="aa-system-status-detail">
          {msg || "An unexpected error stopped this page."}
        </p>
        <p className="aa-system-status-hint">
          {looksDown
            ? "Start the API (port 3333) and database, then retry."
            : "You can retry this page, or go back to the platform home."}
        </p>
        <div className="aa-system-status-actions">
          <button type="button" className="aa-system-status-btn" onClick={() => reset()}>
            Try again
          </button>
          <a href="/platform" className="aa-system-status-link">
            Back to platform
          </a>
        </div>
      </div>
    </main>
  );
}
