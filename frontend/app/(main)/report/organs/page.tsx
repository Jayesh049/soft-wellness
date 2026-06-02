import { Suspense } from "react";
import { OrganHealthWizardPage } from "./OrganHealthWizardPage";

export default function ReportOrgansPage() {
  return (
    <Suspense
      fallback={
        <div style={{ color: "var(--txt3)", fontSize: 12 }}>
          <span className="spin" /> Loading…
        </div>
      }
    >
      <OrganHealthWizardPage />
    </Suspense>
  );
}
