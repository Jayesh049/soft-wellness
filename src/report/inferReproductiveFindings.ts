/**
 * Named reproductive-health findings derived from (1) the parsed fertility
 * VALUES and (2) the report's own comment line. Educational summary only — not a
 * diagnosis. Kept separate from the 20-disease registry.
 */

import type { LabCatalogRow } from "./buildLabCatalog.js";
import type { Patient } from "./interpretLab.js";

export type ReproductiveFinding = {
  key: string;
  label: string;
  severity: "info" | "low" | "medium" | "high";
  detail: string;
  evidence: string[];
};

export function inferReproductiveFindings(
  rows: LabCatalogRow[],
  text: string,
  patient?: Patient
): ReproductiveFinding[] {
  const byKey = new Map<string, number>();
  for (const r of rows) if (r.elementKey && Number.isFinite(r.value)) byKey.set(r.elementKey, r.value);
  const get = (k: string) => byKey.get(k);

  const found = new Map<string, ReproductiveFinding>();
  const add = (f: ReproductiveFinding) => {
    const cur = found.get(f.key);
    if (!cur) found.set(f.key, f);
    else cur.evidence.push(...f.evidence);
  };

  // ── Male / semen ──
  const conc = get("sperm-concentration");
  const total = get("total-sperm-count");
  const totalMot = get("total-motility");
  const progMot = get("progressive-motility");
  const morph = get("sperm-morphology");
  const round = get("semen-round-cells");
  const vol = get("semen-volume");

  let oligo = false, astheno = false, terato = false;

  if (conc !== undefined) {
    if (conc <= 0.1) {
      add({ key: "azoospermia", label: "Azoospermia", severity: "high",
        detail: "No sperm detected in the ejaculate. Needs specialist (andrology) evaluation.",
        evidence: [`Sperm concentration ${conc} million/mL`] });
    } else if (conc < 16) {
      oligo = true;
      const sev = conc < 5 ? "high" : "medium";
      add({ key: "oligozoospermia", label: conc < 5 ? "Severe Oligozoospermia" : "Oligozoospermia", severity: sev,
        detail: "Low sperm concentration (below the WHO reference of 16 million/mL).",
        evidence: [`Sperm concentration ${conc} < 16 million/mL (WHO)`] });
    }
  }
  if ((progMot !== undefined && progMot < 30) || (totalMot !== undefined && totalMot < 42)) {
    astheno = true;
    add({ key: "asthenozoospermia", label: "Asthenozoospermia", severity: "medium",
      detail: "Reduced sperm motility — fewer sperm move forward effectively.",
      evidence: [
        ...(progMot !== undefined && progMot < 30 ? [`Progressive motility ${progMot}% < 30% (WHO)`] : []),
        ...(totalMot !== undefined && totalMot < 42 ? [`Total motility ${totalMot}% < 42% (WHO)`] : [])
      ] });
  }
  if (morph !== undefined && morph < 4) {
    terato = true;
    add({ key: "teratozoospermia", label: "Teratozoospermia", severity: "medium",
      detail: "Low percentage of normally-shaped sperm (below 4% normal forms).",
      evidence: [`Morphology ${morph}% normal < 4% (WHO)`] });
  }
  if (oligo && astheno && terato) {
    add({ key: "oat", label: "Oligoasthenoteratozoospermia (OAT)", severity: "high",
      detail: "Combined low count, motility and morphology — the most significant male-factor pattern.",
      evidence: ["Oligo + Astheno + Teratozoospermia together"] });
  }
  // A sperm morphology line whose number the scan lost is reported as unread,
  // never filled in: the value decides teratozoospermia, so a guess would be a
  // finding. Such a line names normal forms or a percentage; "RBC morphology"
  // on a blood count in the same upload does not.
  const semenValuesRead = [conc, total, totalMot, progMot].some((v) => v !== undefined);
  const morphologyLinePrinted = text
    .split(/\r?\n/)
    .some((l) => /\bmorpholog/i.test(l) && /%|normal\s*forms|sperm|kruger|strict/i.test(l));
  if (morph === undefined && semenValuesRead && morphologyLinePrinted) {
    add({ key: "morphology-unread", label: "Morphology not read", severity: "info",
      detail: "Morphology was printed but could not be read on this scan. Check the value on your paper report.",
      evidence: ["A morphology line with no readable number"] });
  }
  if (round !== undefined && round > 1) {
    add({ key: "leukocytospermia", label: "Leukocytospermia / Pyospermia", severity: "medium",
      detail: "Excess round (white) cells suggest genital-tract infection or inflammation.",
      evidence: [`Round cells ${round} > 1 million/mL`] });
  }
  if (vol !== undefined && vol > 0 && vol < 1.4) {
    add({ key: "hypospermia", label: "Low Semen Volume (Hypospermia)", severity: "low",
      detail: "Ejaculate volume below the WHO reference of 1.4 mL.",
      evidence: [`Volume ${vol} < 1.4 mL (WHO)`] });
  }

  // ── Female / fertility hormones ──
  const amh = get("amh");
  const fsh = get("fsh");
  const lh = get("lh");
  const prl = get("prolactin");
  const testo = get("testosterone");

  if ((amh !== undefined && amh < 1) || (fsh !== undefined && fsh > 12.5)) {
    add({ key: "diminished-ovarian-reserve", label: "Diminished Ovarian Reserve (pattern)", severity: "medium",
      detail: "Low AMH and/or high FSH suggest a reduced egg pool — discuss timing with a specialist.",
      evidence: [
        ...(amh !== undefined && amh < 1 ? [`AMH ${amh} < 1.0 ng/mL`] : []),
        ...(fsh !== undefined && fsh > 12.5 ? [`FSH ${fsh} > 12.5 mIU/mL (follicular)`] : [])
      ] });
  }
  if (prl !== undefined && prl > 23.3) {
    add({ key: "hyperprolactinemia", label: "Hyperprolactinemia (pattern)", severity: "medium",
      detail: "High prolactin can suppress ovulation and cause irregular cycles.",
      evidence: [`Prolactin ${prl} > 23.3 ng/mL`] });
  }
  if ((lh !== undefined && fsh !== undefined && fsh > 0 && lh / fsh >= 2) || (patient?.sex === "F" && testo !== undefined && testo > 70)) {
    add({ key: "pcos-pattern", label: "PCOS Pattern (suggestive)", severity: "medium",
      detail: "A raised LH:FSH ratio and/or high androgens can point toward PCOS — clinical correlation needed.",
      evidence: [
        ...(lh !== undefined && fsh !== undefined && fsh > 0 && lh / fsh >= 2 ? [`LH:FSH ${(lh / fsh).toFixed(1)} ≥ 2`] : []),
        ...(patient?.sex === "F" && testo !== undefined && testo > 70 ? [`Testosterone ${testo} > 70 ng/dL (female)`] : [])
      ] });
  }

  // ── Report's own comment keywords (fill in what the values didn't) ──
  // The short forms andrologists write ("Severe oligo, Astheno, Terato...") are
  // read only on a semen report and only as whole words, so "oligomenorrhoea",
  // "oligo-ovulation" or "teratoma" on another report is not a semen finding.
  const t = text.toLowerCase();
  const semenReport = semenValuesRead || /semen|sperm|androlog|ejaculat/.test(t);
  const stated = (full: string, short: string) =>
    new RegExp(semenReport ? `${full}|\\b${short}\\b(?!-)` : full);
  const kw: Array<[RegExp, ReproductiveFinding]> = [
    [/azoospermia/, { key: "azoospermia", label: "Azoospermia", severity: "high", detail: "Stated in the report.", evidence: ["Noted in report comments"] }],
    [stated("oligo(?:zoo)?spermi", "oligo"), { key: "oligozoospermia", label: "Oligozoospermia", severity: "medium", detail: "Stated in the report.", evidence: ["Noted in report comments"] }],
    [stated("astheno(?:zoo)?spermi", "astheno"), { key: "asthenozoospermia", label: "Asthenozoospermia", severity: "medium", detail: "Stated in the report.", evidence: ["Noted in report comments"] }],
    [stated("terato(?:zoo)?spermi", "terato"), { key: "teratozoospermia", label: "Teratozoospermia", severity: "medium", detail: "Stated in the report.", evidence: ["Noted in report comments"] }],
    [/pyospermia|leukocytospermia/, { key: "leukocytospermia", label: "Leukocytospermia / Pyospermia", severity: "medium", detail: "Stated in the report.", evidence: ["Noted in report comments"] }],
    [/normozoospermia/, { key: "normozoospermia", label: "Normozoospermia (normal)", severity: "info", detail: "Semen parameters within normal limits.", evidence: ["Noted in report comments"] }]
  ];
  for (const [re, f] of kw) if (re.test(t)) add(f);
  // The combined pattern, when its three parts are measured or stated. On a scan
  // that lost the morphology number, the report's own comment carries it.
  if (!found.has("oat") && ["oligozoospermia", "asthenozoospermia", "teratozoospermia"].every((k) => found.has(k))) {
    add({ key: "oat", label: "Oligoasthenoteratozoospermia (OAT)", severity: "high",
      detail: "Combined low count, motility and morphology, the most significant male-factor pattern.",
      evidence: ["Oligo, astheno and teratozoospermia, measured or stated in the report"] });
  }

  const order = { high: 0, medium: 1, low: 2, info: 3 } as const;
  return [...found.values()].sort((a, b) => order[a.severity] - order[b.severity]);
}
