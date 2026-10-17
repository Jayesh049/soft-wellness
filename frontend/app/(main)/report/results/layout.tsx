import type { Metadata } from "next";
import type { ReactNode } from "react";
import { HealthJournalShell } from "@/components/report/HealthJournalShell";
import { HJ_NAME } from "@/lib/health-journal-nav";

/** Browser tab: "Health Journal", and "Lab results · Health Journal" on a section. */
export const metadata: Metadata = {
  title: { default: HJ_NAME, template: `%s · ${HJ_NAME}` }
};

export default function HealthJournalResultsLayout({ children }: { children: ReactNode }) {
  return <HealthJournalShell>{children}</HealthJournalShell>;
}
