# Report reading accuracy — how it is measured and what is claimed

This document defines how we measure Report Analyzer accuracy, what data is
allowed, and how RAG fits (and does **not** fit) the reading pipeline.

## Hard refusal: no PHI scraping

**Do not** auto-download, scrape, or bulk-collect real hospital/clinic patient
reports from the open internet. That material is typically protected health
information (PHI) and collecting it without a lawful agreement is illegal and
unethical.

Lawful sources used by this repo:

| Source | Command / location | Role |
|--------|--------------------|------|
| Hugging Face **NidaanKosha** (de-identified structured labs) | `npm run train:report:download` → `data/report/` | Real lab-name / LOINC diversity for lexicon + organ aggregates |
| Synthetic labeled gold | `npm run report:gen-corpus` → `data/report-corpus/` | Measurable extraction / flag / disease metrics |
| Your own consented PDFs (clinic BAA / IRB) | You upload; annotate into `data/report-gold/` (optional) | Real layout hold-out only when labels exist |
| Public de-id PDF benchmarks (e.g. John Snow Labs) | Manual clone — see `ml/scripts/report_corpus_config.json` | OCR/layout stress tests only |

## Pipeline (accuracy path is deterministic)

```
PDF/text → pdfText (+ OCR if text sparse)
        → parseLabTableRows
        → matchLabRowToElement (lexicon / aliases)
        → interpretRow (High / Low / Normal)
        → inferDiseasesFromLabs + keyword detect (separate metric)
        → optional medical RAG prose (explanations only)
```

**RAG does not decide values, flags, or disease slugs.** Medical corpus retrieval
(`analyzeElementsWithMedicalCorpus`, `MEDICAL_LLM_ENRICH=1`) only enriches
wording after deterministic flags exist. Pouring unlabeled PDFs into `RagChunk`
will not improve CBC row recall.

## What “100%” means here

| Claim | Policy |
|-------|--------|
| **100% on held-out gold** for value extraction + High/Low/Normal | Engineering gate — fix every miss; CI can block regression |
| Disease inference precision / recall | Reported **separately**; precision-first thresholds apply |
| 100% forever on any unknown real-world PDF | **Not claimed** — open-world layout entropy |

Product / docs wording should say: *“100% on labeled eval corpus (date, N=…, split=holdout)”*, not *“100% on any report.”*

## Metrics (run locally)

```bash
npm run report:gen-corpus -- 10000   # size; default 1000; reproducible PRNG
npm run report:score                 # prints + writes data/report-corpus/baselines.json
npm run report:score:gate            # fails CI if holdout extraction/flags below gate
npm run test:report-accuracy         # unit asserts on fixtures
```

### Latest measured holdout run

Synthetic gold, N=10000, 20% holdout (2000 cases). These are the numbers the harness printed, not targets. The `data/report-corpus/baselines.json` committed to the repo is the N=1000 run of the same code, and the frontend banner reads that file rather than repeating any figure written here.

Holdout: value extraction 100% on blood (11048 values), semen (2800) and female (1800); flag accuracy 100% on all three; element recognition 100% on semen and female. Blood disease inference precision 100% (TP 1298, FP 0) and recall 100% (FN 0). Header sex and age parsed on 100% of 2000 reports.

Gate minimums enforced by `report:score:gate` sit below the measured values on purpose, so ordinary PRNG variation between corpus regenerations does not fail the build: extraction and mapping 99%, flags 95%, disease precision and recall 95%, header sex 99%. Override with the `REPORT_GATE_MIN_*` environment variables.

Disease precision was 48.1% before this round of work, and the gain came from three corrections rather than threshold tuning. Lab *test* names (`hba1c`, `egfr`, `bilirubin`) no longer count as evidence of the disease they measure. Keyword matching is word-boundary anchored, so `a1c` stops matching inside `hba1c` and `cad` inside `cadmium`. And the risk formulas (NAFLD-FS, Framingham, CKD-EPI, ADA) now corroborate a slug that a diagnostic threshold already raised instead of creating one, because a risk score is a probability of future disease and the NAFLD-FS middle band is explicitly indeterminate. Watch-band values (prediabetic HbA1c, borderline LDL, mildly reduced eGFR) are carried as `atRisk` signals and no longer become diagnoses.


`report:score` reports per domain:

1. **Value extraction** — ground-truth numeric value found in parsed rows  
2. **Element recognition** — row mapped to the correct organ-panel key  
3. **Flag accuracy** — High/Low/Normal via `interpretRow`  
4. **Blood disease inference** — precision / recall (secondary)

Train vs **holdout** folds are scored separately. Tune aliases/parsers only against
train; use holdout as the honesty gate.

## Closing the gap (loop)

1. Score → triage misses by layout / test name  
2. Patch lexicon, `parseLabTableRows`, `parseReferenceRange`, or OCR  
3. Align disease gold with guideline thresholds (not every mild lab “H”)  
4. Re-score until holdout extraction + flags meet the gate  
5. Train medical RAG (`db:download-medical` / `db:train-medical`) only for explanations  

## Scale “real” structured data (10k docs)

```bash
# Default maxReports in ml/scripts/report_corpus_config.json is 10000
set CORPUS_MAX_REPORTS=10000
npm run train:report:download
```

`train:report:download` downloads HF rows, builds `corpus-index.json` / organ aggregates,
and **inserts every document into Postgres** (`ReportCorpusBatch`, `ReportCorpusDocument`,
`ReportCorpusRow`). Re-running replaces the prior batch for the same dataset.

To ingest an existing `rows.jsonl` without re-downloading:

```bash
npm run train:report:corpus
npm run train:report:db
```

This strengthens lexicon/aggregates. It is **not** a substitute for the labeled
synthetic gold harness above.
