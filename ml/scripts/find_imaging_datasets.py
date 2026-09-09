#!/usr/bin/env python3
"""Search Hugging Face for candidate imaging classification datasets and validate them.

A dataset is only useful for `hf_snapshot` binary training if it exposes plain image
files whose paths carry a class label for BOTH classes. Datasets that are
positives-only, video/segmentation-only, or parquet-only are reported so they are not
copied into imaging_disease_config.json by mistake.

Usage:
  python ml/scripts/find_imaging_datasets.py cataract "lung cancer" tuberculosis
"""

from __future__ import annotations

import sys

from huggingface_hub import HfApi

IMAGE_EXT = (".jpg", ".jpeg", ".png", ".bmp", ".tif", ".tiff", ".webp")

POS_HINTS = (
    "cataract", "tumor", "cancer", "malignant", "abnormal", "positive", "tb",
    "tuberculosis", "pneumonia", "glaucoma", "immature", "mature",
)
NEG_HINTS = ("normal", "healthy", "negative", "benign", "no_", "notumor", "non")


def describe(api: HfApi, repo: str) -> dict:
    try:
        files = api.list_repo_files(repo, repo_type="dataset")
    except Exception as e:  # noqa: BLE001
        return {"repo": repo, "status": f"unreachable ({type(e).__name__})"}

    imgs = [f for f in files if f.lower().endswith(IMAGE_EXT)]
    parquet = [f for f in files if f.lower().endswith(".parquet")]
    if not imgs:
        if not parquet:
            return {"repo": repo, "status": "no-image-files", "files": len(files)}
        return {"repo": repo, "status": "parquet", "parquetFiles": parquet[:3]}

    # Which label hints appear in image paths, and how many images each covers.
    pos = {h: sum(1 for f in imgs if h in f.lower()) for h in POS_HINTS}
    neg = {h: sum(1 for f in imgs if h in f.lower()) for h in NEG_HINTS}
    pos = {k: v for k, v in pos.items() if v}
    neg = {k: v for k, v in neg.items() if v}

    status = "USABLE" if pos and neg else ("positives-only" if pos else "unlabeled-paths")
    return {
        "repo": repo,
        "status": status,
        "images": len(imgs),
        "positiveHints": pos,
        "negativeHints": neg,
        "sample": imgs[:3],
    }


def inspect_parquet(repo: str, max_mb: float = 150.0) -> None:
    """Download the smallest shard and print columns plus the label distribution.

    This is the step that catches datasets whose labels do not actually encode the
    disease (e.g. surgical-phase labels on a 'cataract' repo). Shards are picked by
    size because image-bearing shards are routinely hundreds of MB.
    """
    import polars as pl
    from huggingface_hub import hf_hub_download

    api = HfApi()
    info = api.repo_info(repo, repo_type="dataset", files_metadata=True)
    shards = sorted(
        ((s.rfilename, (s.size or 0) / 1e6) for s in info.siblings if s.rfilename.endswith(".parquet")),
        key=lambda t: t[1],
    )
    if not shards:
        print(f"{repo}: no parquet shards")
        return
    name, mb = shards[0]
    if mb > max_mb:
        print(f"{repo}: smallest shard is {mb:.0f} MB (> {max_mb:.0f} MB limit); skipping")
        return
    print(f"  downloading {name} ({mb:.1f} MB)...")
    path = hf_hub_download(repo, name, repo_type="dataset")
    shards = [name]
    df = pl.read_parquet(path)
    print(f"\n===== {repo}  shard={shards[0]}  rows={df.height}")
    print(f"  columns: {df.columns}")
    for col in df.columns:
        if df[col].dtype == pl.Struct or col.lower() in ("image", "img"):
            continue
        try:
            vc = df[col].value_counts(sort=True).head(8)
            if vc.height <= 12:
                print(f"  {col}: {vc.to_dicts()}")
        except Exception:  # noqa: BLE001, S110
            pass


def main() -> int:
    args = sys.argv[1:]
    if args and args[0] == "--inspect":
        for repo in args[1:]:
            try:
                inspect_parquet(repo)
            except Exception as e:  # noqa: BLE001
                print(f"{repo}: inspect failed ({type(e).__name__}: {e})")
        return 0

    queries = args or ["cataract", "lung cancer", "tuberculosis"]
    api = HfApi()
    for q in queries:
        print(f"\n===== query: {q}")
        try:
            repos = [d.id for d in api.list_datasets(search=q, limit=25)]
        except Exception as e:  # noqa: BLE001
            print(f"  search failed: {e}")
            continue
        for repo in repos:
            info = describe(api, repo)
            if info["status"] in ("no-image-files", "unlabeled-paths"):
                continue
            print(f"  [{info['status']}] {repo}")
            if info["status"] in ("USABLE", "positives-only"):
                print(f"      images={info.get('images')} pos={info.get('positiveHints')} neg={info.get('negativeHints')}")
                print(f"      sample={info.get('sample')}")
            elif info["status"] == "parquet":
                print(f"      parquet={info.get('parquetFiles')}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
