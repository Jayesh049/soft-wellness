# Lab report datasets

De-identified lab data only. **Do not** commit real patient PDFs with PHI.

### Hard refusal — no auto-download of hospital PHI

This project **will not** scrape or auto-download identifiable hospital/clinic
patient reports from the open internet. Use only:

- Hugging Face **NidaanKosha** (de-identified structured rows) via the commands below  
- Synthetic labeled gold under `data/report-corpus/` (`npm run report:gen-corpus`)  
- Reports **you** lawfully own/consent to upload and gold-label  

See [`docs/report-reading-accuracy.md`](../../docs/report-reading-accuracy.md) for
the full accuracy + RAG policy.

## Files (single PDF — your upload)

| File | Description |
|------|-------------|
| `report-pdf-ground-truth.json` | Parsed rows from `report.pdf` (`npm run train:report`) |
| `report-lexicon.json` | Test name → organ element mapping |

## Corpus (multi-report aggregate)

| File | Description |
|------|-------------|
| `corpus/nidaankosha/rows.jsonl` | Downloaded HF rows (one JSON object per line) |
| `corpus-index.json` | Per-report summary (`document_id`, test count, organs) |
| `corpus-organ-aggregate.json` | Per-organ stats across the whole corpus |

### Build corpus + database

```bash
pip install pandas pyarrow huggingface_hub
# Downloads HF rows, builds JSON aggregates, and inserts all documents into Postgres
npm run train:report:download
npm run test:report-corpus
```

`train:report:download` runs three steps in order:

1. `python ml/scripts/download_report_corpus.py` → `corpus/nidaankosha/rows.jsonl`
2. `npm run train:report:corpus` → `corpus-index.json`, `corpus-organ-aggregate.json`
3. `npm run train:report:db` → `ReportCorpusBatch`, `ReportCorpusDocument`, `ReportCorpusRow` tables

Re-importing replaces the prior batch for the same dataset (cascade delete).

To ingest an existing `rows.jsonl` without re-downloading:

```bash
npm run train:report:corpus
npm run train:report:db
```

Requires `DATABASE_URL` and `npm run db:migrate:deploy` (or `db:push`) before first ingest.

Env:

- `CORPUS_MAX_REPORTS` — default **`10000`** (cap unique `document_id`s; set lower for a quick smoke download)
- `CORPUS_HF_DATASET` — default `Yivo/NidaanKosha-100k-V1.0`

## Where to see data in the UI

| Screen | What you see |
|--------|----------------|
| `/report` → Analyze PDF | **Your** upload: full lab table (`labCatalog`) |
| `/report/organs` → **My report** | Body map for the last analyzed PDF |
| `/report/organs` → **Corpus** | Aggregate body map from downloaded reports (counts / averages per organ) |

API: `GET /api/report/corpus/aggregate`

## License / source

- **NidaanKosha-100k-V1.0** (Hugging Face): de-identified structured lab readings; see dataset card for terms.
- Optional synthetic PDFs: John Snow Labs PDF de-id dataset (benchmark only).
