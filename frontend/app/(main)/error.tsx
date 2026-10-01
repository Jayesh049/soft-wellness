"use client";

import { useEffect } from "react";
import { ErrorState } from "../../components/ds/States";
import { Button } from "../../components/ds/Button";

/** Route-level error boundary inside the shell — friendly copy, retry, no stack traces. */
export default function MainError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[agents-assemble] page error", error);
  }, [error]);

  return (
    <div style={{ maxWidth: 720, margin: "48px auto 0" }}>
      <ErrorState
        title="This page hit a problem"
        description="Nothing you entered was lost. You can try again, or head back to the dashboard while we recover."
        detail={error.digest ? `Reference ${error.digest}` : undefined}
        action={
          <>
            <Button variant="primary" iconLeft="refresh-cw" onClick={reset}>
              Try again
            </Button>
            <Button variant="secondary" href="/dashboard">
              Back to dashboard
            </Button>
          </>
        }
      />
    </div>
  );
}
