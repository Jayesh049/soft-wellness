# Lab report datasets

De-identified lab data only. Do not commit real patient PDFs with PHI.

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

### Build corpus

```bash
pip install pandas pyarrow huggingface_hub
npm run train:report:download
npm run train:report:corpus
npm run test:report-corpus
```

Env:

- `CORPUS_MAX_REPORTS` — default `500` (cap unique `document_id`s)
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
