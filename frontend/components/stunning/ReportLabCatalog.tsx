"use client";

import type { LabCatalogRow, ReportLexiconMeta } from "../../lib/types";

type Props = {
  rows: LabCatalogRow[];
  lexicon?: ReportLexiconMeta;
};

export function ReportLabCatalog({ rows, lexicon }: Props) {
  if (!rows.length) return null;

  const mapped = rows.filter((r) => r.elementKey);
  const unmapped = rows.length - mapped.length;

  return (
    <div className="report-lab-catalog" style={{ marginBottom: 18 }}>
      <div
        style={{
          fontSize: "9.5px",
          fontWeight: 600,
          letterSpacing: ".1em",
          textTransform: "uppercase",
          color: "var(--txt3)",
          marginBottom: 6
        }}
      >
        PDF se saare lab tests ({rows.length})
      </div>
      <p style={{ fontSize: 11, color: "var(--txt3)", margin: "0 0 10px", lineHeight: 1.5 }}>
        Ye aapki report se parse kiye gaye saare tests hain.{" "}
        {mapped.length} organ map se match hue, {unmapped} abhi sirf raw list me hain.
        {lexicon?.loaded ? (
          <>
            {" "}
            Dataset: <code>{lexicon.sourcePdf}</code>
            {lexicon.trainedAt ? ` · trained ${new Date(lexicon.trainedAt).toLocaleDateString()}` : ""}
          </>
        ) : (
          <> Backend par <code>npm run train:report</code> chalayein.</>
        )}
      </p>
      <div
        style={{
          maxHeight: 280,
          overflowY: "auto",
          border: "1px solid var(--bdr)",
          borderRadius: "var(--r2)",
          background: "rgba(0,0,0,.25)"
        }}
      >
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
          <thead>
            <tr style={{ color: "var(--txt3)", textAlign: "left" }}>
              <th style={{ padding: "8px 10px", borderBottom: "1px solid var(--bdr)" }}>Test</th>
              <th style={{ padding: "8px 10px", borderBottom: "1px solid var(--bdr)" }}>Value</th>
              <th style={{ padding: "8px 10px", borderBottom: "1px solid var(--bdr)" }}>Organ</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.testName}-${r.valueRaw}-${r.unit ?? ""}`}>
                <td style={{ padding: "6px 10px", borderBottom: "1px solid rgba(255,255,255,.04)" }}>
                  {r.testName}
                </td>
                <td style={{ padding: "6px 10px", borderBottom: "1px solid rgba(255,255,255,.04)" }}>
                  {r.valueRaw}
                  {r.unit ? ` ${r.unit}` : ""}
                </td>
                <td style={{ padding: "6px 10px", borderBottom: "1px solid rgba(255,255,255,.04)" }}>
                  {r.organName ?? "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
