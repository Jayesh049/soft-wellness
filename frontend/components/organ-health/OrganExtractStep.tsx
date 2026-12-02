"use client";

import { useMemo } from "react";
import type { LabCatalogRow, OrganReportEntry, ReportPatient } from "../../lib/types";
import { OrganIconLarge } from "./organIcons";
import { STATUS_LABEL } from "./organHealthShared";
import { NutritionCard } from "../report/NutritionCard";
import { reportNutritionContext } from "../report/ElementFoods";
import { nutritionForOrgan, ORGAN_NAME } from "../../lib/nutrition-kb";
import { nutritionContextFor } from "../../lib/nutrition-context";
import { loadReportOrganSession } from "../../lib/report-organ-session";
import { Icon } from "../ds/icons";
import { plainDashes } from "../care/plain-dashes";

type Props = {
  organ: OrganReportEntry;
  labCatalog?: LabCatalogRow[];
  onBack: () => void;
  onViewElements: () => void;
  /**
   * The report's patient. When the wizard does not pass it, the stored report's
   * patient is used: a child's age rule then still applies (the safer side).
   */
  patient?: ReportPatient | null;
};

function MiniElementRow({ el }: { el: OrganReportEntry["elements"][number] }) {
  return (
    <div className={`organ-el organ-el-${el.status} oh-mini-el`}>
      <div className="organ-el-head">
        <span className="organ-el-name">{plainDashes(el.name)}</span>
        <span className={`organ-el-badge badge-${el.status}`}>{STATUS_LABEL[el.status]}</span>
      </div>
      <div className="organ-el-vals">
        <span className="organ-el-measured">
          {el.measuredValue !== undefined
            ? `Your value: ${el.measuredValue} ${el.measuredUnit ?? el.unit}`
            : "Not found in this report"}
        </span>
        <span className="organ-el-normal">Standard range: {plainDashes(el.normalText)}</span>
      </div>
    </div>
  );
}

export function OrganExtractStep({ organ, labCatalog, onBack, onViewElements, patient: patientProp }: Props) {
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
  const extracted = organ.elements.filter((el) => el.measuredValue !== undefined);
  const catalogForOrgan =
    labCatalog?.filter((r) => r.organSlug === organ.organSlug) ??
    [];

  return (
    <div className="oh-step oh-step-organ">
      <div className="oh-step-nav">
        <button type="button" className="btn btn-g oh-back-btn" onClick={onBack}>
          <Icon name="arrow-left" size={14} /> Body map
        </button>
      </div>

      <div className="oh-organ-hero">
        <div className="oh-organ-icon-wrap">
          <OrganIconLarge organSlug={organ.organSlug} size={140} />
        </div>
        <div>
          <h2 className="oh-step-title">{organ.organName}</h2>
          <p className="oh-step-sub">Results for this organ from your report</p>
          <p className="oh-organ-summary">{plainDashes(organ.summary)}</p>
          <span className={`organ-el-badge badge-${organ.overallStatus}`}>
            {organ.hasData ? STATUS_LABEL[organ.overallStatus] : "No data in report"}
          </span>
        </div>
      </div>

      {(() => {
        const foods = nutritionForOrgan(organ, patient, { ctx });
        return foods ? (
          <NutritionCard
            title={`Foods that may help your ${(ORGAN_NAME[organ.organSlug] ?? organ.organName).toLowerCase()}`}
            entry={foods}
            organSlug={organ.organSlug}
          />
        ) : null;
      })()}

      <div className="oh-extract-panel">
        <h3 className="oh-panel-title">Read from this report</h3>
        {extracted.length === 0 ? (
          <p className="oh-empty-msg">
            No results for this organ were found in the report. All the tests for this organ
            and their standard ranges are listed below.
          </p>
        ) : (
          <ul className="oh-extract-list">
            {extracted.map((el) => (
              <li key={el.key} className={`oh-extract-item oh-extract-${el.status}`}>
                <span className="oh-extract-name">{plainDashes(el.name)}</span>
                <span className="oh-extract-val">
                  {el.measuredValue} {el.measuredUnit ?? el.unit}
                </span>
                <span className={`organ-el-badge badge-${el.status}`}>{STATUS_LABEL[el.status]}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {catalogForOrgan.length > 0 ? (
        <div className="oh-extract-panel">
          <h3 className="oh-panel-title">All tests on the report for {organ.organName} ({catalogForOrgan.length})</h3>
          <ul className="oh-extract-list oh-catalog-mini">
            {catalogForOrgan.map((r) => (
              <li key={`${r.testName}-${r.valueRaw}`} className="oh-extract-item">
                <span className="oh-extract-name">{plainDashes(r.testName)}</span>
                <span className="oh-extract-val">
                  {r.valueRaw}
                  {r.unit ? ` ${r.unit}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="oh-all-elements-panel">
        <h3 className="oh-panel-title">
          Tests for this organ ({organ.elements.length})
        </h3>
        <p className="oh-step-sub" style={{ marginBottom: 12 }}>
          Each test with your value (when the report has it) and its standard range. The button
          below opens the full detail.
        </p>
        <div className="organ-el-list oh-mini-list">
          {organ.elements.map((el) => (
            <MiniElementRow key={el.key} el={el} />
          ))}
        </div>
      </div>

      <button type="button" className="btn btn-p oh-cta" onClick={onViewElements}>
        See each test in detail <Icon name="arrow-right" size={15} />
      </button>
    </div>
  );
}
