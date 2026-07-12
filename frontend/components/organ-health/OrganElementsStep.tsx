"use client";

import type { OrganReportEntry } from "../../lib/types";
import { OrganIconLarge } from "./organIcons";
import { STATUS_LABEL } from "./organHealthShared";
import { ElementFoods } from "../report/ElementFoods";

type Props = {
  organ: OrganReportEntry;
  onBackOrgan: () => void;
  onBackBody: () => void;
};

function ElementRow({ el }: { el: OrganReportEntry["elements"][number] }) {
  return (
    <div className={`organ-el organ-el-${el.status}`}>
      <div className="organ-el-head">
        <span className="organ-el-name">{el.name}</span>
        <span className={`organ-el-badge badge-${el.status}`}>{STATUS_LABEL[el.status]}</span>
      </div>
      <div className="organ-el-vals">
        <span className="organ-el-measured">
          {el.measuredValue !== undefined
            ? `Aapki value: ${el.measuredValue} ${el.measuredUnit ?? el.unit}`
            : "Aapki value: report me nahi mili"}
        </span>
        <span className="organ-el-normal">Perfect (normal): {el.normalText}</span>
      </div>
      <p className="organ-el-why">
        <strong>Kyu perfect hai:</strong> {el.whyNormalMatters}
      </p>
      <div className="organ-el-fixes">
        <span className="organ-el-fixes-label">Theek rakhne / theek karne ke liye:</span>
        <div className="organ-el-chips">
          {el.fixes.map((f) => (
            <span key={f} className="organ-chip">
              {f}
            </span>
          ))}
        </div>
      </div>
      <ElementFoods elementKey={el.key} status={el.status} />
    </div>
  );
}

export function OrganElementsStep({ organ, onBackOrgan, onBackBody }: Props) {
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
          <h2 className="oh-step-title">Is organ ke liye ye elements responsible hain</h2>
          <p className="oh-step-sub">
            {organ.organName} — kitni healthy hai, kyu doctors ise perfect bolte hain, aur kya karein
          </p>
        </div>
      </div>

      <div className="organ-el-list oh-elements-list">
        {organ.elements.map((el) => (
          <ElementRow key={el.key} el={el} />
        ))}
      </div>

      <p className="organ-disclaimer">
        Education / synthetic demo only — keyword-based extraction can miss values. Not a diagnosis.
      </p>
    </div>
  );
}
