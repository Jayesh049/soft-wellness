"use client";

import type { ReactNode } from "react";
import { HealthJournalShell } from "@/components/report/HealthJournalShell";

export default function HealthJournalResultsLayout({ children }: { children: ReactNode }) {
  return <HealthJournalShell>{children}</HealthJournalShell>;
}
