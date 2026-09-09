"use client";

import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { HealthJournalSection } from "@/components/report/HealthJournalSection";
import { HJ_DEFAULT_SECTION, hjPath, isHjSection } from "@/lib/health-journal-nav";

export default function HealthJournalSectionPage() {
  const params = useParams();
  const router = useRouter();
  const raw = typeof params?.section === "string" ? params.section : "";

  useEffect(() => {
    if (!isHjSection(raw)) {
      router.replace(hjPath(HJ_DEFAULT_SECTION));
    }
  }, [raw, router]);

  if (!isHjSection(raw)) return null;

  return <HealthJournalSection section={raw} />;
}
