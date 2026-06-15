import { Suspense } from "react";
import { OrganHealthWizardPage } from "./OrganHealthWizardPage";
import { InlineLoader } from "../../../../components/ui/Loader";

export default function ReportOrgansPage() {
  return (
    <Suspense fallback={<InlineLoader label="Loading…" />}>
      <OrganHealthWizardPage />
    </Suspense>
  );
}
