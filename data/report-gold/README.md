# Report gold (optional — consented real PDFs)

Hand-labeled, lawful lab reports only (clinic BAA / IRB / your own de-id uploads).

**Do not** put scraped hospital PHI here.

## Schema

Mirror `data/report-corpus/corpus.json` cases, e.g.:

```json
{
  "id": "real_0001",
  "domain": "blood",
  "sex": "M",
  "age": 45,
  "layout": "vendor-name",
  "text": "...extracted PDF text...",
  "expected": {
    "labs": [{ "key": "hba1c", "value": 7.2, "unit": "%", "flag": "H" }],
    "diseases": ["diabetes"]
  }
}
```

Point the scorer at this file with:

```bash
REPORT_CORPUS_PATH=data/report-gold/corpus.json npm run report:score
```

Until you add labeled cases, keep this folder empty aside from this README.
