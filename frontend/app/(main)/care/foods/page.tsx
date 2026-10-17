import { Suspense } from "react";
import { CareFoods } from "../../../../components/care/CareFoods";
import { InlineLoader } from "../../../../components/ui/Loader";

export const metadata = { title: "Foods and nutrition" };

export default function CareFoodsPage() {
  return (
    <Suspense fallback={<InlineLoader label="Loading…" />}>
      <CareFoods />
    </Suspense>
  );
}
