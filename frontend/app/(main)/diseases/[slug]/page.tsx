import type { Metadata } from "next";
import { Suspense } from "react";
import { getDiseaseSummaries } from "../../../../lib/fetch-diseases";
import { diseaseTitle } from "../../../../lib/ds/disease-visuals";
import { DiseaseDetail, RegistryUnavailable, UnknownDisease } from "../../../../components/disease/DiseaseDetail";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const list = await getDiseaseSummaries();
  const disease = list.find((d) => d.slug === slug);
  return { title: disease ? diseaseTitle(disease) : "Disease model" };
}

export default async function DiseasePage({ params }: Props) {
  const { slug } = await params;
  const list = await getDiseaseSummaries();
  const disease = list.find((d) => d.slug === slug);

  // An empty registry means the API didn't answer — not that the disease doesn't exist.
  if (list.length === 0) return <RegistryUnavailable />;
  if (!disease) return <UnknownDisease slug={slug} />;

  return (
    <Suspense>
      <DiseaseDetail disease={disease} />
    </Suspense>
  );
}
