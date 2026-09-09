import { redirect } from "next/navigation";
import { HJ_DEFAULT_SECTION, hjPath } from "@/lib/health-journal-nav";

/** /report/results → /report/results/overview */
export default function ReportResultsIndexPage() {
  redirect(hjPath(HJ_DEFAULT_SECTION));
}
