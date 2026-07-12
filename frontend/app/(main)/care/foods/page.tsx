import { Suspense } from "react";
import { CareFoods } from "../../../../components/care/CareFoods";
import { InlineLoader } from "../../../../components/ui/Loader";

export default function CareFoodsPage() {
  return (
    <Suspense fallback={<InlineLoader label="Loading…" />}>
      <CareFoods />
    </Suspense>
  );
}
