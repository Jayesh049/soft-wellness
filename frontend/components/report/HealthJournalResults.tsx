"use client";

/**
 * @deprecated Use /report/results/[section] routes + HealthJournalShell.
 * Kept as a thin redirect for any leftover imports.
 */
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { CalmLoader } from "../ui/CalmLoader";
import { HJ_DEFAULT_SECTION, hjPath } from "../../lib/health-journal-nav";

export function HealthJournalResults() {
  const router = useRouter();
  useEffect(() => {
    router.replace(hjPath(HJ_DEFAULT_SECTION));
  }, [router]);
  return (
    <div className="hj-root hj-loading">
      <CalmLoader overlay label="Opening your lab journal…" />
    </div>
  );
}
