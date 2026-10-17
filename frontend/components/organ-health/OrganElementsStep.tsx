"use client";

import { useMemo } from "react";
import type { OrganReportEntry, ReportPatient } from "../../lib/types";
import { OrganIconLarge } from "./organIcons";
import { STATUS_LABEL } from "./organHealthShared";
import { ElementFoods } from "../report/ElementFoods";
import { loadReportOrganSession } from "../../lib/report-organ-session";

type Props = {
  organ: OrganReportEntry;
  onBackOrgan: () => void;
  onBackBody: () => void;
  /** The report's patient; falls back to the stored report's patient (see OrganExtractStep). */
  patient?: ReportPatient | null;
};

function ElementRow({ el, patient }: { el: OrganReportEntry["elements"][number]; patient: ReportPatient | null }) {
  return (
    <div className={`organ-el organ-el-${el.status}`}>
      <div className="organ-el-head">
        <span className="organ-el-name">{el.name}</span>
        <span className={`organ-el-badge badge-${el.status}`}>{STATUS_LABEL[el.status]}</span>
      </div>
      <div className="organ-el-vals">
        <span className="organ-el-measured">
          {el.measuredValue !== undefined
            ? `Your value: ${el.measuredValue} ${el.measuredUnit ?? el.unit}`
            : "Your value: not found in this report"}
        </span>
        <span className="organ-el-normal">Perfect (normal): {el.normalText}</span>
      </div>
      <p className="organ-el-why">
        <strong>Why it matters:</strong> {el.whyNormalMatters}
      </p>
      <div className="organ-el-fixes">
        <span className="organ-el-fixes-label">To maintain or improve:</span>
        <div className="organ-el-chips">
          {el.fixes.map((f) => (
            <span key={f} className="organ-chip">
              {f}
            </span>
          ))}
        </div>
      </div>
      <ElementFoods elementKey={el.key} status={el.status} patient={patient} />
    </div>
  );
}

export function OrganElementsStep({ organ, onBackOrgan, onBackBody, patient: patientProp }: Props) {
  const patient = useMemo(
    () => patientProp ?? loadReportOrganSession()?.organReport?.patient ?? null,
    [patientProp]
  );
  return (
    <div className="oh-step oh-step-elements">
      <div className="oh-step-nav">
        <button type="button" className="btn btn-g oh-back-btn" onClick={onBackOrgan}>
          ← {organ.organName}
        </button>
        <button type="button" className="btn btn-g oh-back-btn" onClick={onBackBody}>
          Body diagram
        </button>
      </div>

      <div className="oh-elements-head">
        <OrganIconLarge organSlug={organ.organSlug} size={64} />
        <div>
          <h2 className="oh-step-title">Elements responsible for this organ</h2>
          <p className="oh-step-sub">
            {organ.organName} — how healthy it is, why doctors call it ideal, and what to do
          </p>
        </div>
      </div>

      <div className="organ-el-list oh-elements-list">
        {organ.elements.map((el) => (
          <ElementRow key={el.key} el={el} patient={patient} />
        ))}
      </div>

      <p className="organ-disclaimer">
        Education / synthetic demo only — keyword-based extraction can miss values. Not a diagnosis.
      </p>
    </div>
  );
}
