"use client";

import { useEffect } from "react";

export default function GlobalError({
  error,
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[global error]", error);
  }, [error]);

  const msg = error?.message?.trim() || "An unexpected error stopped the app.";
  const looksDown = /ECONNREFUSED|fetch failed|network|Failed to fetch|database|Can't reach/i.test(
    msg
  );

  return (
    <html lang="en" data-theme="dark">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          background: "#0f1412",
          color: "#e8ebe6",
          fontFamily: "'DM Sans', system-ui, sans-serif",
          padding: 24
        }}
      >
        <main role="alert" style={{ maxWidth: 420, textAlign: "center" }}>
          <p style={{ letterSpacing: "0.12em", textTransform: "uppercase", opacity: 0.6, fontSize: 12 }}>
            Agents Assemble
          </p>
          <h1 style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", fontSize: 36, margin: "8px 0 12px" }}>
            {looksDown ? "System is down" : "Something went wrong"}
          </h1>
          <p style={{ opacity: 0.85, lineHeight: 1.5 }}>{msg}</p>
          <button
            type="button"
            onClick={() => reset()}
            style={{
              marginTop: 20,
              height: 44,
              padding: "0 18px",
              borderRadius: 12,
              border: 0,
              background: "#c4a35a",
              color: "#1a1a14",
              fontWeight: 700,
              cursor: "pointer"
            }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}