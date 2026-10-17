import type { Metadata } from "next";
import type { ReactNode } from "react";
import { HJ_HEADINGS, isHjSection } from "@/lib/health-journal-nav";

type Props = { params: Promise<{ section: string }> };

/**
 * Metadata only: the section's name in the browser tab ("Lab results ·
 * Health Journal"). The page itself is a client component, so the title
 * lives here.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { section } = await params;
  return isHjSection(section) ? { title: HJ_HEADINGS[section].title } : {};
}

export default function HealthJournalSectionLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
