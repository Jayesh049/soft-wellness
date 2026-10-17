#!/usr/bin/env python3
"""Subsets of one hold-out evaluation that a slug's dataset config asks for, from the predictions on file.

  python ml/scripts/holdout_subsets.py --slug brain-tumor             # writes ml/artifacts/imaging-staging/<slug>/eval/holdout-subsets.json
  python ml/scripts/holdout_subsets.py --slug brain-tumor --check     # recomputes and compares with that file (exit 1 when it differs)
  python ml/scripts/holdout_subsets.py --slug brain-tumor --promoted --check   # the same for the copy in data/imaging-test/<slug>/

Nothing is scored again and nothing is chosen here. The rows are predictions.csv exactly as
eval_imaging.py --staged wrote them (one evaluation per model), the threshold is metrics.json
threshold (chosen on validation images during training), and what is cut is fixed by the
dataset config and the SUBSETS table below, not by the results. The file re-cuts those rows:

- zMatched: the AUROC over positive / negative pairs on the same slice level only (manifest.csv
  extra.<levelField>), where anything that merely follows the slice position scores 0.5 (the
  definition of ml/scripts/ingest/brain-tumor.py z_matched_auroc), with a patient-cluster
  bootstrap interval that draws exactly the resamples of eval_imaging.py clusterBootstrap;
- withoutEdgeNegatives: the same numbers without the hold-out negatives that
  checks/metadata-probe.json edgeNegatives lists (labelQualityCaveats), and how many of those
  the model called positive;
- byStratum: per value of the split's stratification field (manifest.csv extra.<strataField>);
- sizeBands: sensitivity by lesion size on the image (manifest.csv extra.<sizeField>), in the
  bands the Phase 4c review reported.

Image-level intervals are Wilson and treat images as independent, which images of one patient
are not; every subset also carries imaging_metrics.cluster_bootstrap_ci over the same rows,
which resamples whole split.csv clusters. promote_staged_model.py copies the file next to
metrics.json, and write_model_card.py prints it (with its SHA-256 in Sources) only when its
binding (model, metrics.json and predictions.csv hashes) matches the model the card describes.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import statistics
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from imaging_common import (  # noqa: E402
    REPO,
    checks_dir,
    data_relative,
    imaging_data_root,
    manifest_csv_path,
    read_split,
    split_csv_path,
)
from imaging_metrics import (  # noqa: E402
    BOOTSTRAP_RESAMPLES,
    BOOTSTRAP_SEED,
    METRIC_DECIMALS,
    cluster_bootstrap_ci,
    compute_metrics,
    read_predictions,
    wilson,
)

FILE_NAME = "holdout-subsets.json"
SCHEMA = 1

# What each slug's config asks to be cut from its hold-out. A slug without an entry gets no file.
SUBSETS: dict[str, dict] = {
    "brain-tumor": {
        "askedBy": [
            "ml/datasets/brain-tumor.json shortcutBaselines.readThis: the z-matched AUROC next to the hold-out AUROC, and the score without the edge negatives",
            "ml/datasets/brain-tumor.json labelQualityCaveats: the edge negatives listed in checks/metadata-probe.json edgeNegatives",
            "ml/datasets/brain-tumor.json splitNote: the split is stratified by cohort (GBM, LGG)",
            "the Phase 4c review of brain-tumor (finding 3): sensitivity by tumour size on the slice",
        ],
        "levelField": "slice_index",
        "levelMeaning": "axial slice index on the 1 mm template grid (manifest.csv extra.slice_index)",
        "strataField": "cohort",
        "sizeField": "tumourPixels",
        "sizeMeaning": "tumour voxels (non-zero mask) on the 240 x 240 source slice of the 1 mm template grid, so about square millimetres (manifest.csv extra.tumourPixels)",
        "sizeBands": [50, 200, 500, 1000, 3000],
        "edgeNegatives": True,
    },
    "bone-fracture": {
        "askedBy": [
            "ml/datasets/bone-fracture.json split.stratifyByExtra and stratifyNote: the split is stratified by initialExam "
            "(1 first trauma presentation, 0 follow-up; follow-ups are 95.8% fracture in part 1)",
            "ml/datasets/bone-fracture.json cleaning: keep initial and follow-up exams and report both",
        ],
        "strataField": "initialExam",
    },
}


class SubsetsError(RuntimeError):
    pass


def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _r(x: float | None) -> float | None:
    return None if x is None else round(float(x), METRIC_DECIMALS)


def _auc(y: np.ndarray, s: np.ndarray) -> float | None:
    """Mann-Whitney AUROC, a tie counting one half (the same value as imaging_metrics.auroc)."""
    pos, neg = s[y == 1], s[y == 0]
    if len(pos) == 0 or len(neg) == 0:
        return None
    q = np.sort(neg)
    below = np.searchsorted(q, pos, side="left")
    not_above = np.searchsorted(q, pos, side="right")
    return float((below.sum() + 0.5 * (not_above - below).sum()) / (len(pos) * len(neg)))


def z_matched(y: np.ndarray, s: np.ndarray, z: np.ndarray) -> tuple[float | None, int, int]:
    """(AUROC over same-level pairs only, levels used, pairs). Levels with one class are skipped."""
    num = den = 0.0
    levels = 0
    order = np.argsort(z, kind="stable")
    zs, ys, ss = z[order], y[order], s[order]
    cuts = np.flatnonzero(zs[1:] != zs[:-1]) + 1
    for ya, sa in zip(np.split(ys, cuts), np.split(ss, cuts)):
        p = int(ya.sum())
        n = len(ya) - p
        if p == 0 or n == 0:
            continue
        num += _auc(ya, sa) * p * n
        den += p * n
        levels += 1
    return (num / den if den else None), levels, int(den)


def cluster_resamples(labels: list[int], clusters: list[str], resamples: int = BOOTSTRAP_RESAMPLES, seed: int = BOOTSTRAP_SEED):
    """The row indices of every cluster-bootstrap resample, drawn exactly as imaging_metrics.cluster_bootstrap_ci draws them."""
    y_all = np.asarray(labels, dtype=np.int64)
    members: dict[str, list[int]] = {}
    for i, c in enumerate(clusters):
        members.setdefault(str(c), []).append(i)
    if len(members) < 2:
        return
    strata: dict[str, list[np.ndarray]] = {}
    for c in sorted(members):
        idx = np.asarray(members[c], dtype=np.int64)
        kinds = set(y_all[idx].tolist())
        name = "mixed" if len(kinds) > 1 else ("positive" if 1 in kinds else "negative")
        strata.setdefault(name, []).append(idx)
    rng = np.random.default_rng(seed)
    for _ in range(resamples):
        parts = []
        for name in sorted(strata):
            group = strata[name]
            for k in rng.integers(0, len(group), len(group)):
                parts.append(group[k])
        yield np.concatenate(parts)


def _ci(values: list[float]) -> list[float] | None:
    if not values:
        return None
    lo, hi = np.percentile(values, [2.5, 97.5])
    return [round(float(lo), METRIC_DECIMALS), round(float(hi), METRIC_DECIMALS)]


def summarise(rows: list[tuple], threshold: float, with_levels: bool) -> dict:
    """Metrics of a set of hold-out rows (path, label, score, cluster, group, extra)."""
    labels = [r[1] for r in rows]
    probs = [r[2] for r in rows]
    clusters = [r[3] for r in rows]
    m = compute_metrics(labels, probs, threshold)
    out = {
        "samples": len(rows),
        "positive": sum(labels),
        "negative": len(labels) - sum(labels),
        "groups": len({r[4] for r in rows}),
        "auroc": m["auroc"],
        "accuracy": m["accuracy"],
        "accuracyCi95": m["accuracyCi95"],
        "sensitivity": m["sensitivity"],
        "sensitivityCi95": m["sensitivityCi95"],
        "specificity": m["specificity"],
        "specificityCi95": m["specificityCi95"],
        "confusion": m["confusion"],
    }
    cb = cluster_bootstrap_ci(labels, probs, clusters, threshold)
    if cb:
        out["clusterBootstrap"] = {k: cb[k] for k in ("clusters", "accuracyCi95", "sensitivityCi95", "specificityCi95", "aurocCi95")}
    if with_levels:
        y = np.asarray(labels, dtype=np.int64)
        s = np.asarray(probs, dtype=np.float64)
        z = np.asarray([r[5]["level"] for r in rows])
        auc, levels, pairs = z_matched(y, s, z)
        zm: dict = {"auroc": _r(auc), "levels": levels, "pairs": pairs}
        boot_z, boot_all = [], []
        for idx in cluster_resamples(labels, clusters):
            a, _, _ = z_matched(y[idx], s[idx], z[idx])
            if a is not None:
                boot_z.append(a)
            b = _auc(y[idx], s[idx])
            if b is not None:
                boot_all.append(b)
        zm["clusterBootstrapCi95"] = _ci(boot_z)
        zm["clusterBootstrapResamplesUsed"] = len(boot_z)
        out["zMatched"] = zm
        # The same draws must give the AUROC interval of cluster_bootstrap_ci, or the z-matched interval is not comparable.
        if cb and _ci(boot_all) != cb.get("aurocCi95"):
            raise SubsetsError(f"the resamples differ from cluster_bootstrap_ci: AUROC {_ci(boot_all)} against {cb.get('aurocCi95')}")
    return out


def _band_name(lo: int, hi: int | None) -> str:
    return f"{lo} or more" if hi is None else f"{lo} to {hi - 1}"


def build(slug: str, eval_dir: Path, data_root: Path | None = None) -> dict:
    spec = SUBSETS.get(slug)
    if spec is None:
        raise SubsetsError(f"{slug}: no subsets are asked for (SUBSETS in ml/scripts/holdout_subsets.py)")
    metrics_path = eval_dir / "metrics.json"
    pred_path = eval_dir / "predictions.csv"
    metrics = json.loads(metrics_path.read_text(encoding="utf-8"))
    threshold = float(metrics["threshold"])
    root = imaging_data_root(data_root)
    man_path = manifest_csv_path(slug, root)
    extra: dict[str, dict] = {}
    with man_path.open("r", encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            extra[data_relative(slug, r["path"])] = json.loads(r["extra"] or "{}")
    split_rows = {data_relative(slug, r.path): r for r in read_split(slug, root) if r.split == "holdout"}

    rows = []
    for rel, _, label, prob in read_predictions(pred_path):
        if rel not in split_rows or rel not in extra:
            raise SubsetsError(f"{rel} is not a hold-out row of split.csv and manifest.csv")
        e = extra[rel]
        info = {
            "level": e.get(spec["levelField"]) if spec.get("levelField") else None,
            "stratum": e.get(spec["strataField"]) if spec.get("strataField") else None,
            "size": e.get(spec["sizeField"]) if spec.get("sizeField") else None,
        }
        rows.append((rel, int(label), float(prob), split_rows[rel].cluster, split_rows[rel].group, info))
    if len(rows) != metrics.get("samples"):
        raise SubsetsError(f"predictions.csv has {len(rows)} rows, metrics.json samples {metrics.get('samples')}")

    with_levels = bool(spec.get("levelField"))
    all_rows = summarise(rows, threshold, with_levels)
    # A recompute of what metrics.json already says; a difference means the inputs are not the evaluated ones.
    for key in ("auroc", "accuracy", "sensitivity", "specificity", "confusion"):
        if all_rows[key] != metrics.get(key):
            raise SubsetsError(f"recomputed {key} {all_rows[key]} differs from metrics.json {metrics.get(key)}")
    mcb = metrics.get("clusterBootstrap") or {}
    if mcb and (all_rows.get("clusterBootstrap") or {}).get("aurocCi95") != mcb.get("aurocCi95"):
        raise SubsetsError("the cluster bootstrap does not recompute to metrics.json clusterBootstrap")

    inputs = {
        "metrics.json": _sha(metrics_path),
        "predictions.csv": _sha(pred_path),
        "manifest.csv": _sha(man_path),
        "split.csv": _sha(split_csv_path(slug, root)),
    }
    out: dict = {
        "schema": SCHEMA,
        "slug": slug,
        "what": "subsets of the one hold-out evaluation on file; nothing scored again, nothing chosen",
        "askedBy": spec["askedBy"],
        "writtenBy": "ml/scripts/holdout_subsets.py",
        "writtenAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
        "binding": {"artifactSha256": metrics.get("artifactSha256"), "metaSha256": metrics.get("metaSha256"), "inputs": inputs},
        "threshold": threshold,
        "thresholdFrom": "metrics.json threshold (torch-meta.json, chosen on the validation part of the training patients)",
        "intervals": (
            "Ci95 next to a measure is Wilson over images (optimistic: images of one patient are not independent); "
            "clusterBootstrap resamples whole split.csv clusters (imaging_metrics.cluster_bootstrap_ci, "
            f"{BOOTSTRAP_RESAMPLES} resamples, seed {BOOTSTRAP_SEED}); zMatched.clusterBootstrapCi95 uses the same resamples"
        ),
        "fields": {k: spec[k] for k in ("levelField", "levelMeaning", "strataField", "sizeField", "sizeMeaning") if spec.get(k)},
        "allHoldout": all_rows,
    }

    if spec.get("edgeNegatives"):
        probe_path = checks_dir(slug, root) / "metadata-probe.json"
        probe = json.loads(probe_path.read_text(encoding="utf-8"))
        inputs["checks/metadata-probe.json"] = _sha(probe_path)
        edge = probe.get("edgeNegatives") or {}
        kind: dict[str, str] = {}
        for p in edge.get("insideTumourZRange") or []:
            kind[data_relative(slug, p)] = "insideTumourZRange"
        for mm, paths in (edge.get("pastTumourZRange") or {}).items():
            for p in paths:
                kind[data_relative(slug, p)] = f"past{mm}mm"
        listed = [r for r in rows if r[0] in kind]
        if any(r[1] != 0 for r in listed):
            raise SubsetsError("an edge negative of metadata-probe.json is a positive row of predictions.csv")
        calls: dict[str, list[int]] = {}
        for r in listed:
            c = calls.setdefault(kind[r[0]], [0, 0])
            c[1] += 1
            c[0] += int(r[2] >= threshold)
        others = [r for r in rows if r[1] == 0 and r[0] not in kind]
        other_pos = sum(1 for r in others if r[2] >= threshold)
        out["edgeNegatives"] = {
            "from": "checks/metadata-probe.json edgeNegatives",
            "inHoldout": len(listed),
            "calledPositive": {
                k: {"calledPositive": v[0], "of": v[1], "rate": _r(v[0] / v[1]), "wilson": wilson(v[0], v[1])} for k, v in sorted(calls.items())
            },
            "otherNegativesCalledPositive": {
                "calledPositive": other_pos,
                "of": len(others),
                "rate": _r(other_pos / len(others)) if others else None,
                "wilson": wilson(other_pos, len(others)),
            },
        }
        out["withoutEdgeNegatives"] = summarise([r for r in rows if r[0] not in kind], threshold, with_levels)

    if spec.get("strataField"):
        values = sorted({str(r[5]["stratum"]) for r in rows})
        out["byStratum"] = {v: summarise([r for r in rows if str(r[5]["stratum"]) == v], threshold, with_levels) for v in values}

    if spec.get("sizeField"):
        edges = list(spec["sizeBands"])
        positives = [r for r in rows if r[1] == 1]
        if any(not isinstance(r[5]["size"], (int, float)) for r in positives):
            raise SubsetsError(f"a positive row has no manifest extra.{spec['sizeField']}")
        bands = []
        bounds = ([(None, edges[0])] if any(r[5]["size"] < edges[0] for r in positives) else []) + [
            (lo, edges[i + 1] if i + 1 < len(edges) else None) for i, lo in enumerate(edges)
        ]
        for lo, hi in bounds:
            part = [r for r in positives if (lo is None or r[5]["size"] >= lo) and (hi is None or r[5]["size"] < hi)]
            found = sum(1 for r in part if r[2] >= threshold)
            band = {
                "band": f"below {hi}" if lo is None else _band_name(lo, hi),
                "positives": len(part),
                "found": found,
                "sensitivity": _r(found / len(part)) if part else None,
                "sensitivityCi95": wilson(found, len(part)),
                "groups": len({r[4] for r in part}),
            }
            cb = cluster_bootstrap_ci([r[1] for r in part], [r[2] for r in part], [r[3] for r in part], threshold) if part else None
            if cb:
                band["clusterBootstrapSensitivityCi95"] = cb["sensitivityCi95"]
            bands.append(band)
        missed = [r[5]["size"] for r in positives if r[2] < threshold]
        out["sizeBands"] = {
            "field": spec["sizeField"],
            "bands": bands,
            "medianSizeOfMissedPositives": statistics.median(missed) if missed else None,
            "medianSizeOfAllPositives": statistics.median([r[5]["size"] for r in positives]) if positives else None,
            "missedPositives": len(missed),
            "groupsWithAMissedPositive": len({r[4] for r in positives if r[2] < threshold}),
        }
    return out


def _stable(data: dict) -> dict:
    return {k: v for k, v in data.items() if k != "writtenAt"}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Hold-out subsets a slug's dataset config asks for (no re-scoring)")
    ap.add_argument("--slug", required=True)
    ap.add_argument("--promoted", action="store_true", help="the copy next to data/imaging-test/<slug>/metrics.json")
    ap.add_argument("--check", action="store_true", help="recompute and compare with the file on disk; write nothing")
    ap.add_argument("--data-root", default=None)
    args = ap.parse_args(argv)
    eval_dir = (REPO / "data" / "imaging-test" / args.slug) if args.promoted else (REPO / "ml" / "artifacts" / "imaging-staging" / args.slug / "eval")
    target = eval_dir / FILE_NAME
    try:
        data = build(args.slug, eval_dir, Path(args.data_root) if args.data_root else None)
    except SubsetsError as exc:
        print(f"REFUSED for {args.slug}: {exc}", file=sys.stderr)
        return 1
    if args.check:
        try:
            on_disk = json.loads(target.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            print(f"{target} is missing or unreadable", file=sys.stderr)
            return 1
        if _stable(on_disk) != _stable(data):
            print(f"{target} differs from a fresh computation", file=sys.stderr)
            return 1
        print(f"{target.relative_to(REPO).as_posix()} is up to date")
        return 0
    tmp = target.with_name(target.name + ".tmp")
    tmp.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8", newline="\n")
    tmp.replace(target)
    print(json.dumps(data, indent=2))
    print(f"wrote {target.relative_to(REPO).as_posix()}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
