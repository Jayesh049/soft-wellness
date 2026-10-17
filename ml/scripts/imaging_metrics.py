"""Held-out metrics, file manifests and hashes for the imaging pipeline.

Standard library only, so the summary builder can recompute every number in CI
without numpy or torch. The one exception is bootstrap_auroc_ci(), which imports
numpy when it is called (its resampling is defined by numpy's default_rng).

Definitions used everywhere (eval_imaging.py, build_metrics_summary.py,
check_duplicate_leakage.py, train_imaging_transfer.py, the sidecar):

  label            1 for an image under <slug>/positive, 0 under <slug>/negative.
  relative_path    the image path relative to <root>/<slug>, with "/" separators,
                   for example "negative/0001.jpg".
  manifest hash    SHA-256 of the UTF-8 text made of one line per image,
                   "relative_path<TAB>file_sha256<TAB>label", sorted, each line
                   ending in "\\n".
  meta hash        SHA-256 of torch-meta.json with CRLF read as LF. The file is
                   text, and with core.autocrlf a Windows checkout holds CRLF while
                   Linux holds LF; both must give the same hash. For an LF file it
                   is the plain SHA-256 of the bytes.
  probability      the model's positive-class probability rounded to 6 decimals,
                   exactly as predictions.csv stores it. Every metric is computed
                   from these rounded values, so it can be recomputed from the CSV.
"""
from __future__ import annotations

import csv
import hashlib
import math
from collections.abc import Iterable, Sequence
from pathlib import Path

# The image types the training tree is read with (imaging_common uses the same set),
# so the hold-out, the training manifest and the duplicate check see the same files.
IMAGE_EXTS = frozenset({".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif"})
LABEL_DIRS = (("negative", 0), ("positive", 1))

PREDICTION_COLUMNS = ("relative_path", "file_sha256", "label", "probability")
PROBABILITY_DECIMALS = 6
METRIC_DECIMALS = 4
Z_95 = 1.96
ECE_BINS = 10
BOOTSTRAP_RESAMPLES = 2000
BOOTSTRAP_SEED = 20261007


# ── hashes and manifests ───────────────────────────────────────────────


def file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with Path(path).open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def bytes_sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def meta_bytes_sha256(data: bytes) -> str:
    """Hash of torch-meta.json content with CRLF read as LF (see the module docstring)."""
    return hashlib.sha256(data.replace(b"\r\n", b"\n")).hexdigest()


def meta_sha256(path: Path) -> str:
    return meta_bytes_sha256(Path(path).read_bytes())


def list_labelled(root: Path, slug: str) -> list[tuple[Path, str, int]]:
    """Every image under <root>/<slug>/{negative,positive} as (path, relative_path, label), sorted."""
    base = Path(root) / slug
    out: list[tuple[Path, str, int]] = []
    for folder, label in LABEL_DIRS:
        d = base / folder
        if not d.is_dir():
            continue
        for p in sorted(d.rglob("*")):
            if p.is_file() and p.suffix.lower() in IMAGE_EXTS:
                out.append((p, p.relative_to(base).as_posix(), label))
    return out


def manifest_sha256(entries: Iterable[tuple[str, str, int]]) -> str:
    """Manifest hash of (relative_path, file_sha256, label) entries (see the module docstring)."""
    lines = sorted(f"{rel}\t{sha}\t{int(label)}" for rel, sha, label in entries)
    h = hashlib.sha256()
    for line in lines:
        h.update(line.encode("utf-8"))
        h.update(b"\n")
    return h.hexdigest()


def folder_manifest(root: Path, slug: str) -> tuple[str, list[tuple[str, str, int]]]:
    """(manifest hash, entries) of every labelled image under <root>/<slug>."""
    entries = [(rel, file_sha256(p), label) for p, rel, label in list_labelled(root, slug)]
    return manifest_sha256(entries), entries


# ── predictions.csv ─────────────────────────────────────────────────────


def round_probability(p: float) -> float:
    return float(f"{float(p):.{PROBABILITY_DECIMALS}f}")


def write_predictions(path: Path, rows: Iterable[tuple[str, str, int, float]]) -> None:
    """Write predictions.csv sorted by relative_path, LF line endings, 6-decimal probabilities."""
    ordered = sorted(rows, key=lambda r: r[0])
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(PREDICTION_COLUMNS)
        for rel, sha, label, prob in ordered:
            w.writerow([rel, sha, int(label), f"{float(prob):.{PROBABILITY_DECIMALS}f}"])
    tmp.replace(path)


def read_predictions(path: Path) -> list[tuple[str, str, int, float]]:
    """Rows of predictions.csv. Raises ValueError on a malformed file."""
    with Path(path).open("r", encoding="utf-8", newline="") as f:
        reader = csv.reader(f)
        header = next(reader, None)
        if tuple(header or ()) != PREDICTION_COLUMNS:
            raise ValueError(f"{path}: header must be {','.join(PREDICTION_COLUMNS)}, got {header}")
        rows: list[tuple[str, str, int, float]] = []
        for i, rec in enumerate(reader, start=2):
            if not rec:
                continue
            if len(rec) != len(PREDICTION_COLUMNS):
                raise ValueError(f"{path}:{i}: expected {len(PREDICTION_COLUMNS)} columns, got {len(rec)}")
            rel, sha, label, prob = rec
            if label not in ("0", "1"):
                raise ValueError(f"{path}:{i}: label must be 0 or 1, got {label!r}")
            p = float(prob)
            if not 0.0 <= p <= 1.0 or math.isnan(p):
                raise ValueError(f"{path}:{i}: probability out of range: {prob!r}")
            rows.append((rel, sha, int(label), p))
    return rows


# ── metrics ─────────────────────────────────────────────────────────────


def _r(x: float | None) -> float | None:
    return None if x is None else round(float(x), METRIC_DECIMALS)


def average_ranks(values: Sequence[float]) -> list[float]:
    """1-based ranks, ties given the mean of the ranks they span."""
    order = sorted(range(len(values)), key=lambda i: values[i])
    ranks = [0.0] * len(values)
    i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and values[order[j + 1]] == values[order[i]]:
            j += 1
        avg = (i + j) / 2.0 + 1.0
        for k in range(i, j + 1):
            ranks[order[k]] = avg
        i = j + 1
    return ranks


def auroc(labels: Sequence[int], scores: Sequence[float]) -> float | None:
    """Area under the ROC curve via the Mann-Whitney U statistic with average ranks.

    A tied positive/negative pair counts one half, as in sklearn's roc_auc_score.
    None when either class is absent (the area is undefined).
    """
    n_pos = sum(1 for y in labels if y == 1)
    n_neg = len(labels) - n_pos
    if n_pos == 0 or n_neg == 0:
        return None
    ranks = average_ranks([float(s) for s in scores])
    rank_sum_pos = sum(r for r, y in zip(ranks, labels) if y == 1)
    u = rank_sum_pos - n_pos * (n_pos + 1) / 2.0
    return u / (n_pos * n_neg)


def wilson(successes: int, n: int, z: float = Z_95) -> list[float] | None:
    """Wilson score interval from exact counts, rounded to 4 decimals. None when n is 0."""
    if n <= 0:
        return None
    p = successes / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return [round(max(0.0, centre - half), METRIC_DECIMALS), round(min(1.0, centre + half), METRIC_DECIMALS)]


def brier(labels: Sequence[int], probs: Sequence[float]) -> float | None:
    if not labels:
        return None
    return sum((float(p) - float(y)) ** 2 for y, p in zip(labels, probs)) / len(labels)


def ece(labels: Sequence[int], probs: Sequence[float], bins: int = ECE_BINS) -> float | None:
    """Expected calibration error of the positive-class probability.

    Equal-width bins over [0, 1] ([0, 0.1), [0.1, 0.2), ..., [0.9, 1.0], the last one
    closed); the gap between the mean probability and the positive rate in each
    bin, weighted by the share of images in the bin.
    """
    n = len(labels)
    if n == 0:
        return None
    count = [0] * bins
    sum_p = [0.0] * bins
    sum_y = [0.0] * bins
    for y, p in zip(labels, probs):
        b = min(int(float(p) * bins), bins - 1)
        count[b] += 1
        sum_p[b] += float(p)
        sum_y[b] += float(y)
    total = 0.0
    for b in range(bins):
        if count[b]:
            total += (count[b] / n) * abs(sum_y[b] / count[b] - sum_p[b] / count[b])
    return total


def confusion(labels: Sequence[int], preds: Sequence[int]) -> dict[str, int]:
    tn = fp = fn = tp = 0
    for y, p in zip(labels, preds):
        if y == 1:
            tp += p == 1
            fn += p != 1
        else:
            fp += p == 1
            tn += p != 1
    return {"tn": int(tn), "fp": int(fp), "fn": int(fn), "tp": int(tp)}


def compute_metrics(labels: Sequence[int], probs: Sequence[float], threshold: float) -> dict:
    """Every threshold and ranking metric for one hold-out, rounded to 4 decimals.

    `probs` must already be rounded to 6 decimals (round_probability) so the
    numbers can be recomputed from predictions.csv. The bootstrap interval for
    the AUROC is separate (bootstrap_auroc_ci) because it needs numpy.
    """
    labels = [int(y) for y in labels]
    probs = [float(p) for p in probs]
    preds = [1 if p >= threshold else 0 for p in probs]
    c = confusion(labels, preds)
    n = len(labels)
    tn, fp, fn, tp = c["tn"], c["fp"], c["fn"], c["tp"]
    return {
        "samples": n,
        "threshold": threshold,
        "accuracy": _r((tp + tn) / n) if n else None,
        "accuracyCi95": wilson(tp + tn, n),
        "sensitivity": _r(tp / (tp + fn)) if (tp + fn) else None,
        "sensitivityCi95": wilson(tp, tp + fn),
        "specificity": _r(tn / (tn + fp)) if (tn + fp) else None,
        "specificityCi95": wilson(tn, tn + fp),
        "precision": _r(tp / (tp + fp)) if (tp + fp) else None,
        "recall": _r(tp / (tp + fn)) if (tp + fn) else None,
        "auroc": _r(auroc(labels, probs)),
        "brier": _r(brier(labels, probs)),
        "ece": _r(ece(labels, probs)),
        "confusion": c,
    }


def bootstrap_auroc_ci(
    labels: Sequence[int],
    scores: Sequence[float],
    resamples: int = BOOTSTRAP_RESAMPLES,
    seed: int = BOOTSTRAP_SEED,
) -> list[float] | None:
    """Percentile 95% interval of the AUROC over stratified bootstrap resamples.

    Each resample draws the positives with replacement, then the negatives with
    replacement, from numpy.random.default_rng(seed), so the class counts stay
    fixed and the result is the same on every run. None when either class is absent.
    """
    import numpy as np  # noqa: PLC0415 - only this function needs numpy

    y = np.asarray(labels, dtype=np.int64)
    s = np.asarray(scores, dtype=np.float64)
    pos = s[y == 1]
    neg = s[y == 0]
    n_pos, n_neg = len(pos), len(neg)
    if n_pos == 0 or n_neg == 0:
        return None
    rng = np.random.default_rng(seed)
    aucs = np.empty(resamples, dtype=np.float64)
    for i in range(resamples):
        p = pos[rng.integers(0, n_pos, n_pos)]
        q = np.sort(neg[rng.integers(0, n_neg, n_neg)])
        below = np.searchsorted(q, p, side="left")
        not_above = np.searchsorted(q, p, side="right")
        # Mann-Whitney U: each negative below a positive counts 1, each tie 1/2.
        aucs[i] = (below.sum() + 0.5 * (not_above - below).sum()) / (n_pos * n_neg)
    lo, hi = np.percentile(aucs, [2.5, 97.5])
    return [round(float(lo), METRIC_DECIMALS), round(float(hi), METRIC_DECIMALS)]


CLUSTER_BOOTSTRAP_METHOD = (
    "whole clusters (split.csv cluster: one patient, case, lesion or subject after duplicate merging) drawn with "
    "replacement within their stratum (negative, positive or mixed clusters), numpy default_rng(seed); percentile "
    "2.5-97.5; a resample without a class is left out of the metrics that need that class"
)


def cluster_bootstrap_ci(
    labels: Sequence[int],
    probs: Sequence[float],
    clusters: Sequence[str],
    threshold: float,
    resamples: int = BOOTSTRAP_RESAMPLES,
    seed: int = BOOTSTRAP_SEED,
) -> dict | None:
    """95% intervals of accuracy, sensitivity, specificity and AUROC that resample whole clusters.

    Images of one patient (or case, lesion, subject) are not independent, so the
    image-level intervals (Wilson, the stratified image bootstrap) are too narrow when
    a cluster holds several images. Here every resample draws clusters, not images.
    None when there are fewer than two clusters.
    """
    import numpy as np  # noqa: PLC0415

    y_all = np.asarray(labels, dtype=np.int64)
    p_all = np.asarray(probs, dtype=np.float64)
    members: dict[str, list[int]] = {}
    for i, c in enumerate(clusters):
        members.setdefault(str(c), []).append(i)
    if len(members) < 2:
        return None
    strata: dict[str, list[np.ndarray]] = {}
    for c in sorted(members):
        idx = np.asarray(members[c], dtype=np.int64)
        kinds = set(y_all[idx].tolist())
        name = "mixed" if len(kinds) > 1 else ("positive" if 1 in kinds else "negative")
        strata.setdefault(name, []).append(idx)
    rng = np.random.default_rng(seed)
    acc, sens, spec, aucs = [], [], [], []
    for _ in range(resamples):
        parts = []
        for name in sorted(strata):
            group = strata[name]
            for k in rng.integers(0, len(group), len(group)):
                parts.append(group[k])
        idx = np.concatenate(parts)
        y, p = y_all[idx], p_all[idx]
        pred = p >= threshold
        acc.append(float((pred == (y == 1)).mean()))
        pos, neg = p[y == 1], p[y == 0]
        if len(pos):
            sens.append(float((pos >= threshold).mean()))
        if len(neg):
            spec.append(float((neg < threshold).mean()))
        if len(pos) and len(neg):
            q = np.sort(neg)
            below = np.searchsorted(q, pos, side="left")
            not_above = np.searchsorted(q, pos, side="right")
            aucs.append(float((below.sum() + 0.5 * (not_above - below).sum()) / (len(pos) * len(neg))))

    def ci(values: list[float]) -> list[float] | None:
        if not values:
            return None
        lo, hi = np.percentile(values, [2.5, 97.5])
        return [round(float(lo), METRIC_DECIMALS), round(float(hi), METRIC_DECIMALS)]

    return {
        "clusters": len(members),
        "clustersByStratum": {name: len(group) for name, group in sorted(strata.items())},
        "resamples": resamples,
        "seed": seed,
        "threshold": threshold,
        "method": CLUSTER_BOOTSTRAP_METHOD,
        "accuracyCi95": ci(acc),
        "sensitivityCi95": ci(sens),
        "specificityCi95": ci(spec),
        "aurocCi95": ci(aucs),
        "resamplesUsed": {"accuracy": len(acc), "sensitivity": len(sens), "specificity": len(spec), "auroc": len(aucs)},
    }
