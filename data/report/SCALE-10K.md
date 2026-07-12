# Lexicon enrichment from NidaanKosha (lawful de-id)

After `npm run train:report:download` with `CORPUS_MAX_REPORTS=10000` (default in
`ml/scripts/report_corpus_config.json`), the pipeline also loads every document into
Postgres (`ReportCorpusDocument` / `ReportCorpusRow`). Then rebuild aggregates if needed:

```bash
npm run train:report:corpus   # only if you skipped the full download chain
npm run train:report:db         # only if rows.jsonl exists but DB is empty
npm run test:report-corpus
```

Output:

- `data/report/corpus-index.json`
- `data/report/corpus-organ-aggregate.json`
- Lexicon hints absorbed into `data/report/report-lexicon.json` by the trainScript path

This scales **real structured** lab naming diversity. Measuring reading accuracy
still requires the **labeled** synthetic / gold harness (`docs/report-reading-accuracy.md`).
