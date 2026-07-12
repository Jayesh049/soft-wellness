"use client";

import type { LabCatalogRow, OrganReportEntry } from "../../lib/types";
import { OrganIconLarge } from "./organIcons";
import { STATUS_LABEL } from "./organHealthShared";
import { NutritionCard } from "../report/NutritionCard";
import { nutritionForOrganSlug, ORGAN_NAME } from "../../lib/nutrition-kb";

type Props = {
  organ: OrganReportEntry;
  labCatalog?: LabCatalogRow[];
  onBack: () => void;
  onViewElements: () => void;
};

function MiniElementRow({ el }: { el: OrganReportEntry["elements"][number] }) {
  return (
    <div className={`organ-el organ-el-${el.status} oh-mini-el`}>
      <div className="organ-el-head">
        <span className="organ-el-name">{el.name}</span>
        <span className={`organ-el-badge badge-${el.status}`}>{STATUS_LABEL[el.status]}</span>
      </div>
      <div className="organ-el-vals">
        <span className="organ-el-measured">
          {el.measuredValue !== undefined
            ? `Aapki value: ${el.measuredValue} ${el.measuredUnit ?? el.unit}`
            : "Report me nahi mili"}
        </span>
        <span className="organ-el-normal">Normal: {el.normalText}</span>
      </div>
    </div>
  );
}

export function OrganExtractStep({ organ, labCatalog, onBack, onViewElements }: Props) {
  const extracted = organ.elements.filter((el) => el.measuredValue !== undefined);
  const catalogForOrgan =
    labCatalog?.filter((r) => r.organSlug === organ.organSlug) ??
    [];

  return (
    <div className="oh-step oh-step-organ">
      <div className="oh-step-nav">
        <button type="button" className="btn btn-g oh-back-btn" onClick={onBack}>
          ← Body diagram
        </button>
      </div>

      <div className="oh-organ-hero">
        <div className="oh-organ-icon-wrap">
          <OrganIconLarge organSlug={organ.organSlug} size={140} />
        </div>
        <div>
          <h2 className="oh-step-title">{organ.organName}</h2>
          <p className="oh-step-sub">Aapki report se is organ ka data</p>
          <p className="oh-organ-summary">{organ.summary}</p>
          <span className={`organ-el-badge badge-${organ.overallStatus}`}>
            {organ.hasData ? STATUS_LABEL[organ.overallStatus] : "No data in report"}
          </span>
        </div>
      </div>

      {(() => {
        const foods = nutritionForOrganSlug(organ.organSlug);
        return foods ? (
          <NutritionCard
            title={`Foods that heal your ${ORGAN_NAME[organ.organSlug] ?? organ.organName}`}
            entry={foods}
            organSlug={organ.organSlug}
          />
        ) : null;
      })()}

      <div className="oh-extract-panel">
        <h3 className="oh-panel-title">Report se nikala hua (extraction)</h3>
        {extracted.length === 0 ? (
          <p className="oh-empty-msg">
            Is report me is organ ke liye koi lab value match nahi hui. Neeche saari responsible
            cheezein reference range ke saath dikh rahi hain.
          </p>
        ) : (
          <ul className="oh-extract-list">
            {extracted.map((el) => (
              <li key={el.key} className={`oh-extract-item oh-extract-${el.status}`}>
                <span className="oh-extract-name">{el.name}</span>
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
          <h3 className="oh-panel-title">PDF se saari tests — {organ.organName} ({catalogForOrgan.length})</h3>
          <ul className="oh-extract-list oh-catalog-mini">
            {catalogForOrgan.map((r) => (
              <li key={`${r.testName}-${r.valueRaw}`} className="oh-extract-item">
                <span className="oh-extract-name">{r.testName}</span>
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
          Is organ ke liye saari responsible cheezein ({organ.elements.length})
        </h3>
        <p className="oh-step-sub" style={{ marginBottom: 12 }}>
          Har element: aapki value (agar report me hai), normal range, aur healthy kyu hai — detail ke
          liye neeche button dabayein.
        </p>
        <div className="organ-el-list oh-mini-list">
          {organ.elements.map((el) => (
            <MiniElementRow key={el.key} el={el} />
          ))}
        </div>
      </div>

      <button type="button" className="btn btn-p oh-cta" onClick={onViewElements}>
        Poori detail: kyu perfect hai + kaise theek karein →
      </button>
    </div>
  );
}
