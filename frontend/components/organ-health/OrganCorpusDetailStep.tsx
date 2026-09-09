"use client";

import type { CorpusOrganAggregateEntry } from "../../lib/types";

type Props = {
  organ: CorpusOrganAggregateEntry;
  totalReports: number;
  sources: string[];
  onBack: () => void;
};

export function OrganCorpusDetailStep({ organ, totalReports, sources, onBack }: Props) {
  return (
    <div className="oh-step oh-step-corpus">
      <div className="oh-step-nav">
        <button type="button" className="btn btn-g oh-back-btn" onClick={onBack}>
          ← Body diagram
        </button>
      </div>

      <h2 className="oh-step-title">{organ.organName}</h2>
      <p className="oh-step-sub">
        Corpus aggregate — mapped tests for this organ across {organ.reportCount.toLocaleString()} reports (
        {totalReports.toLocaleString()} total reports)
      </p>

      {organ.elements.length === 0 ? (
        <p className="oh-empty-msg">No mapped tests found in the corpus for this organ yet.</p>
      ) : (
        <div className="oh-corpus-table-wrap">
          <table className="oh-corpus-table">
            <thead>
              <tr>
                <th>Test</th>
                <th>Reports</th>
                <th>Avg</th>
                <th>Range</th>
                <th>% Low</th>
                <th>% Normal</th>
                <th>% High</th>
              </tr>
            </thead>
            <tbody>
              {organ.elements.map((el) => (
                <tr key={el.elementKey}>
                  <td>
                    <strong>{el.name}</strong>
                    <span className="oh-corpus-unit"> {el.unit}</span>
                  </td>
                  <td>{el.reportCount.toLocaleString()}</td>
                  <td>{el.avg}</td>
                  <td>
                    {el.min} – {el.max}
                  </td>
                  <td>{el.pctLow}%</td>
                  <td>{el.pctNormal}%</td>
                  <td>{el.pctHigh}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="oh-corpus-footer">
        Source: {sources.join(", ") || "NidaanKosha"} · de-identified public lab data · education only
      </p>
    </div>
  );
}
