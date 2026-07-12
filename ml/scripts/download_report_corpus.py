#!/usr/bin/env python3
"""
Download de-identified lab report rows for corpus aggregate training.
Uses huggingface_hub + pandas (works on Python 3.14; avoids datasets.load_dataset).

Usage:
  python ml/scripts/download_report_corpus.py
  CORPUS_MAX_REPORTS=200 python ml/scripts/download_report_corpus.py
  CORPUS_MAX_REPORTS=10000 python ml/scripts/download_report_corpus.py

Lawful de-identified Hugging Face data only — never scrape hospital PHI PDFs.
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
CONFIG_PATH = REPO / "ml" / "scripts" / "report_corpus_config.json"


def main() -> int:
    cfg = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    max_reports = int(os.environ.get("CORPUS_MAX_REPORTS", cfg.get("maxReports", 10000)))

    try:
        import pyarrow.parquet as pq
        from huggingface_hub import hf_hub_download, list_repo_files
    except ImportError:
        print("Install: pip install pyarrow huggingface_hub", file=sys.stderr)
        return 1

    source = cfg["sources"][0]
    dataset_id = os.environ.get("CORPUS_HF_DATASET", source["dataset"])
    out_dir = REPO / source["outDir"]
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / source.get("outFile", "rows.jsonl")

    cols = source["columns"]
    doc_col = cols["documentId"]
    name_col = cols["testName"]
    val_col = cols["value"]
    unit_col = cols["unit"]
    loinc_col = cols.get("loinc", "loinc")

    parquet_files = [
        f
        for f in list_repo_files(dataset_id, repo_type="dataset")
        if f.endswith(".parquet") and "/train" in f.replace("\\", "/")
    ]
    if not parquet_files:
        parquet_files = [f for f in list_repo_files(dataset_id, repo_type="dataset") if f.endswith(".parquet")]
    if not parquet_files:
        print("No parquet files found in dataset repo.", file=sys.stderr)
        return 1

    print(f"Reading {dataset_id} ({len(parquet_files)} parquet files, max {max_reports} reports)...")

    seen_docs: set[str] = set()
    written = 0
    scanned = 0

    with out_path.open("w", encoding="utf-8") as fout:
        for pf in parquet_files:
            if len(seen_docs) >= max_reports and written > 0:
                break
            print(f"  file {pf}...")
            local = hf_hub_download(dataset_id, pf, repo_type="dataset")
            parquet = pq.ParquetFile(local)

            for batch in parquet.iter_batches(batch_size=20_000):
                if len(seen_docs) >= max_reports:
                    break
                tbl = batch.to_pydict()
                n = len(tbl.get(doc_col, []))
                scanned += n

                for i in range(n):
                    doc_id = str(tbl[doc_col][i] or "").strip()
                    if not doc_id:
                        continue

                    if doc_id not in seen_docs:
                        if len(seen_docs) >= max_reports:
                            continue
                        seen_docs.add(doc_id)

                    test_name = str(tbl[name_col][i] or "").strip()
                    if not test_name:
                        continue

                    try:
                        value = float(tbl[val_col][i])
                    except (TypeError, ValueError):
                        continue

                    unit = tbl.get(unit_col, [None] * n)[i]
                    loinc = tbl.get(loinc_col, [None] * n)[i]

                    fout.write(
                        json.dumps(
                            {
                                "document_id": doc_id,
                                "test_name": test_name,
                                "value": value,
                                "unit": "" if unit is None else str(unit).strip(),
                                "loinc": "" if loinc is None else str(loinc).strip(),
                            },
                            ensure_ascii=False,
                        )
                        + "\n"
                    )
                    written += 1

            print(f"    docs={len(seen_docs)} rows_written={written}")
            if len(seen_docs) >= max_reports:
                break

    meta = {
        "dataset": dataset_id,
        "parquetFiles": parquet_files,
        "maxReports": max_reports,
        "uniqueDocuments": len(seen_docs),
        "rowsWritten": written,
        "rowsScanned": scanned,
    }
    (out_dir / "meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")

    print(f"Wrote {out_path} ({written} rows, {len(seen_docs)} documents)")
    if len(seen_docs) < min(50, max_reports):
        print("WARNING: few documents collected — check network or dataset id.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
