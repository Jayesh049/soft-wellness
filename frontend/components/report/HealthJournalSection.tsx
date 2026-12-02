"use client";

/**
 * Renders the active Health Journal section for /report/results/[section].
 */
import { useRouter } from "next/navigation";
import type { NavId } from "./journal/shared";
import { OverviewView } from "./journal/OverviewView";
import { EvidenceView } from "./journal/EvidenceView";
import { JournalView } from "./journal/JournalView";
import { NutritionView } from "./journal/NutritionView";
import { LifestyleView } from "./journal/LifestyleView";
import { PlanView } from "./journal/PlanView";
import { ResourcesView } from "./journal/ResourcesView";
import { ReferenceRangesView } from "./journal/ReferenceRangesView";
import { BodyMapView } from "./journal/BodyMapView";
import { LabsView } from "./journal/LabsView";
import { TrendsView } from "./journal/TrendsView";
import { NotesView } from "./journal/NotesView";
import { RemindersView } from "./journal/RemindersView";
import { hjPath } from "../../lib/health-journal-nav";
import { useHealthJournal } from "../../lib/use-health-journal-session";

export function HealthJournalSection({ section }: { section: NavId }) {
  const router = useRouter();
  const {
    session,
    result,
    analyses,
    needs,
    normals,
    checked,
    onToggle,
    vegOnly,
    analyzedAt
  } = useHealthJournal();

  const go = (id: NavId) => router.push(hjPath(id));
  // Age and sex as printed on the report: every food list, activity list and
  // range in the journal follows it (an unknown age keeps the adult content).
  const patient = result.organReport?.patient ?? session.organReport.patient ?? null;

  if (section === "overview") {
    return (
      <OverviewView
        analyses={analyses}
        needs={needs}
        analyzedAt={analyzedAt}
        filename={session.filename}
        onNav={go}
        result={result}
      />
    );
  }

  if (section === "labs") {
    return (
      <LabsView
        analyses={analyses}
        analyzedAt={analyzedAt}
        checked={checked}
        onToggle={onToggle}
        vegOnly={vegOnly}
        patient={patient}
        labCatalog={result.labCatalog}
      />
    );
  }

  if (section === "bodymap") {
    return <BodyMapView filename={session.filename} onOpenLabs={() => go("labs")} />;
  }

  if (section === "evidence") {
    return <EvidenceView needs={needs} diseases={result.detectedDiseases ?? []} patient={patient} />;
  }

  if (section === "journal") {
    return <JournalView currentAnalyzedAt={analyzedAt} />;
  }

  if (section === "nutrition") {
    return <NutritionView needs={needs} normals={normals} vegOnly={vegOnly} patient={patient} labCatalog={result.labCatalog} />;
  }

  if (section === "lifestyle") {
    return (
      <LifestyleView
        needs={needs}
        yoga={result.yogaRecommendation ?? null}
        checked={checked}
        onToggle={onToggle}
        onNav={go}
        patient={patient}
      />
    );
  }

  if (section === "plan") {
    return <PlanView needs={needs} patient={patient} />;
  }

  if (section === "trends") {
    return <TrendsView patient={patient} />;
  }

  if (section === "notes") {
    return (
      <NotesView
        markers={analyses.map((a) => ({ key: a.elementKey, name: a.elementName }))}
      />
    );
  }

  if (section === "reminders") {
    const suggestions = needs
      .flatMap((a) => (a.howToFix ?? []).slice(0, 1))
      .filter((s, i, arr) => arr.indexOf(s) === i)
      .slice(0, 6);
    return <RemindersView suggestions={suggestions} />;
  }

  if (section === "reference") {
    return <ReferenceRangesView />;
  }

  if (section === "resources") {
    return <ResourcesView citations={analyses.flatMap((a) => a.citations ?? [])} />;
  }

  return null;
}
