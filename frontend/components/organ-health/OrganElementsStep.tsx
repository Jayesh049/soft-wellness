"use client";

import { useMemo } from "react";
import type { OrganReportEntry, ReportPatient } from "../../lib/types";
import { OrganIconLarge } from "./organIcons";
import { STATUS_LABEL } from "./organHealthShared";
import { ElementFoods, reportNutritionContext } from "../report/ElementFoods";
import { nutritionContextFor, splitHowToFix, type NutritionContext } from "../../lib/nutrition-context";
import { loadReportOrganSession } from "../../lib/report-organ-session";
import { Icon } from "../ds/icons";
import { plainDashes } from "../care/plain-dashes";

type Props = {
  organ: OrganReportEntry;
  onBackOrgan: () => void;
  onBackBody: () => void;
  /** The report's patient; falls back to the stored report's patient (see OrganExtractStep). */
  patient?: ReportPatient | null;
};

function ElementRow({
  el,
  patient,
  ctx
}: {
  el: OrganReportEntry["elements"][number];
  patient: ReportPatient | null;
  ctx: NutritionContext;
}) {
  // The app's own foods are listed below (ElementFoods), so the analyzer's food, drink and
  // supplement lines are set aside here and only its care steps show (DESIGN 7, A11).
  const careSteps = [...new Set(splitHowToFix(el.fixes).care)];
  return (
    <div className={`organ-el organ-el-${el.status}`}>
      <div className="organ-el-head">
        <span className="organ-el-name">{plainDashes(el.name)}</span>
        <span className={`organ-el-badge badge-${el.status}`}>{STATUS_LABEL[el.status]}</span>
      </div>
      <div className="organ-el-vals">
        <span className="organ-el-measured">
          {el.measuredValue !== undefined
            ? `Your value: ${el.measuredValue} ${el.measuredUnit ?? el.unit}`
            : "Your value: not found in this report"}
        </span>
        <span className="organ-el-normal">Standard range: {plainDashes(el.normalText)}</span>
      </div>
      <p className="organ-el-why">
        <strong>Why it matters:</strong> {plainDashes(el.whyNormalMatters)}
      </p>
      {careSteps.length > 0 && (
        <div className="organ-el-fixes">
          <span className="organ-el-fixes-label">What may help:</span>
          <div className="organ-el-chips">
            {careSteps.map((f) => (
              <span key={f} className="organ-chip">
                {plainDashes(f)}
              </span>
            ))}
          </div>
        </div>
      )}
      <ElementFoods elementKey={el.key} status={el.status} patient={patient} ctx={ctx} />
    </div>
  );
}

export function OrganElementsStep({ organ, onBackOrgan, onBackBody, patient: patientProp }: Props) {
  const patient = useMemo(
    () => patientProp ?? loadReportOrganSession()?.organReport?.patient ?? null,
    [patientProp]
  );
  // The report's food context, the same one every page builds; without a stored report, this organ's values.
  const ctx = useMemo(() => {
    const session = loadReportOrganSession();
    return session
      ? reportNutritionContext(session)
      : nutritionContextFor(organ.elements.filter((el) => el.measuredValue !== undefined), patient);
  }, [organ, patient]);
  return (
    <div className="oh-step oh-step-elements">
      <div className="oh-step-nav">
        <button type="button" className="btn btn-g oh-back-btn" onClick={onBackOrgan}>
          <Icon name="arrow-left" size={14} /> {organ.organName}
        </button>
        <button type="button" className="btn btn-g oh-back-btn" onClick={onBackBody}>
          Body map
        </button>
      </div>

      <div className="oh-elements-head">
        <OrganIconLarge organSlug={organ.organSlug} size={64} />
        <div>
          <h2 className="oh-step-title">Tests for this organ</h2>
          <p className="oh-step-sub">
            {organ.organName}: what each test shows, why it matters and what may help
          </p>
        </div>
      </div>

      <div className="organ-el-list oh-elements-list">
        {organ.elements.map((el) => (
          <ElementRow key={el.key} el={el} patient={patient} ctx={ctx} />
        ))}
      </div>

      <p className="organ-disclaimer">
        Educational only, not a diagnosis. A value on the report can be missed, so check against your paper report.
      </p>
    </div>
  );
}
