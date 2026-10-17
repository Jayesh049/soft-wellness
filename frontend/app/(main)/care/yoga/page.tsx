import { Suspense } from "react";
import { CareYoga } from "../../../../components/care/CareYoga";
import { InlineLoader } from "../../../../components/ui/Loader";

export const metadata = { title: "Yoga and exercises" };

export default function CareYogaPage() {
  return (
    <Suspense fallback={<InlineLoader label="Loading…" />}>
      <CareYoga />
    </Suspense>
  );
}
