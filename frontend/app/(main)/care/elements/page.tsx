import { Suspense } from "react";
import { CareElements } from "../../../../components/care/CareElements";
import { InlineLoader } from "../../../../components/ui/Loader";

export const metadata = { title: "Test details" };

export default function CareElementsPage() {
  return (
    <Suspense fallback={<InlineLoader label="Loading…" />}>
      <CareElements />
    </Suspense>
  );
}
