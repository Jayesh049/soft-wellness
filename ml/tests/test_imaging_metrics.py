"""imaging_metrics: AUROC with ties, Wilson, ECE, Brier, bootstrap, manifests, predictions.csv."""
from __future__ import annotations

import math

import numpy as np
import pytest
from imaging_metrics import (
    auroc,
    bootstrap_auroc_ci,
    brier,
    compute_metrics,
    ece,
    manifest_sha256,
    meta_bytes_sha256,
    read_predictions,
    round_probability,
    wilson,
    write_predictions,
)
from scipy.stats import binomtest
from sklearn.metrics import brier_score_loss, roc_auc_score


def _random_case(rng: np.random.Generator, n: int, levels: int):
    labels = rng.integers(0, 2, n)
    labels[0], labels[1] = 0, 1  # both classes present
    # Few distinct score values, so most scores are tied.
    scores = rng.integers(0, levels, n) / max(levels - 1, 1)
    return labels.tolist(), scores.tolist()


@pytest.mark.parametrize("levels", [2, 3, 5, 50])
def test_auroc_matches_sklearn_with_ties(levels):
    rng = np.random.default_rng(levels)
    for _ in range(40):
        n = int(rng.integers(2, 80))
        labels, scores = _random_case(rng, n, levels)
        assert auroc(labels, scores) == pytest.approx(roc_auc_score(labels, scores), abs=1e-12)


def test_auroc_edge_cases():
    assert auroc([0, 1, 0, 1], [0.3, 0.3, 0.3, 0.3]) == 0.5  # all tied
    assert auroc([0, 0, 1, 1], [0.1, 0.2, 0.8, 0.9]) == 1.0
    assert auroc([0, 0, 1, 1], [0.9, 0.8, 0.2, 0.1]) == 0.0
    assert auroc([1, 1, 1], [0.1, 0.5, 0.9]) is None
    assert auroc([], []) is None


def test_old_trapezoid_order_bug_is_gone():
    # Sorting by score without grouping ties made the old trainer AUC depend on the
    # input order of tied scores. The rank statistic does not.
    labels = [1, 0, 1, 0]
    scores = [0.5, 0.5, 0.5, 0.5]
    assert auroc(labels, scores) == auroc(list(reversed(labels)), scores) == 0.5


@pytest.mark.parametrize("k,n", [(0, 10), (10, 10), (81, 263), (117, 143), (1, 1), (605, 1039)])
def test_wilson_matches_scipy(k, n):
    lo, hi = wilson(k, n)
    ref = binomtest(k, n).proportion_ci(confidence_level=0.95, method="wilson")
    # scipy uses z = 1.95996..., the pipeline uses 1.96 like the API; both round to 4 places.
    assert lo == pytest.approx(ref.low, abs=2e-4)
    assert hi == pytest.approx(ref.high, abs=2e-4)
    assert 0.0 <= lo <= k / n <= hi <= 1.0


def test_wilson_known_value_and_empty():
    # Newcombe (1998), 81 successes out of 263: 0.2553 to 0.3662.
    assert wilson(81, 263) == [0.2553, 0.3662]
    assert wilson(0, 0) is None


def test_ece_by_hand():
    labels = [0, 0, 1, 1]
    probs = [0.05, 0.15, 0.85, 0.95]
    # One image per bin, gaps 0.05, 0.15, 0.15, 0.05, each weighted 1/4.
    assert ece(labels, probs) == pytest.approx(0.1, abs=1e-12)
    # Perfect calibration inside one bin.
    assert ece([1, 0, 0, 0], [0.25, 0.25, 0.25, 0.25]) == pytest.approx(0.0, abs=1e-12)
    # A probability of exactly 1.0 belongs to the last bin, not an 11th one.
    assert ece([1], [1.0]) == pytest.approx(0.0, abs=1e-12)
    assert ece([], []) is None


def test_ece_uses_ten_equal_width_bins():
    # 0.105 and 0.195 share the bin [0.1, 0.2) only when there are 10 equal-width bins:
    # mean probability 0.15, positive rate 0.5, gap 0.35. With 9 bins they split.
    assert ece([0, 1], [0.105, 0.195]) == pytest.approx(0.35, abs=1e-12)
    # 0.09 and 0.11 straddle the edge at 0.1: two bins, gaps 0.09 and 0.89, each half.
    assert ece([0, 1], [0.09, 0.11]) == pytest.approx(0.49, abs=1e-12)


def _ece_reference(labels, probs, bins=10):
    """ECE with numpy and explicit edges np.linspace(0, 1, bins + 1), the last bin closed."""
    y = np.asarray(labels, dtype=float)
    p = np.asarray(probs, dtype=float)
    edges = np.linspace(0.0, 1.0, bins + 1)
    idx = np.clip(np.digitize(p, edges[1:-1], right=False), 0, bins - 1)
    total = 0.0
    for b in range(bins):
        mask = idx == b
        if mask.any():
            total += mask.mean() * abs(y[mask].mean() - p[mask].mean())
    return total


@pytest.mark.parametrize("seed", range(5))
def test_ece_matches_a_numpy_reference(seed):
    rng = np.random.default_rng(seed)
    n = 500
    probs = rng.random(n)
    labels = (rng.random(n) < probs ** 1.5).astype(int)
    assert ece(labels.tolist(), probs.tolist()) == pytest.approx(_ece_reference(labels, probs), abs=1e-12)


def test_brier_matches_sklearn():
    rng = np.random.default_rng(3)
    labels = rng.integers(0, 2, 200).tolist()
    probs = [round_probability(p) for p in rng.random(200)]
    assert brier(labels, probs) == pytest.approx(brier_score_loss(labels, probs), abs=1e-12)


def test_compute_metrics_counts_and_threshold_boundary():
    labels = [1, 1, 1, 0, 0, 0, 0]
    probs = [0.9, 0.5, 0.2, 0.5, 0.1, 0.0, 0.7]
    m = compute_metrics(labels, probs, 0.5)  # a probability equal to the threshold is positive
    assert m["confusion"] == {"tn": 2, "fp": 2, "fn": 1, "tp": 2}
    assert m["samples"] == 7
    assert m["accuracy"] == round(4 / 7, 4)
    assert m["sensitivity"] == round(2 / 3, 4)
    assert m["specificity"] == 0.5
    assert m["accuracyCi95"] == wilson(4, 7)
    assert m["sensitivityCi95"] == wilson(2, 3)
    assert m["specificityCi95"] == wilson(2, 4)
    assert m["auroc"] == round(roc_auc_score(labels, probs), 4)


def test_bootstrap_is_deterministic_and_brackets_the_estimate():
    rng = np.random.default_rng(11)
    labels = rng.integers(0, 2, 300).tolist()
    scores = [round_probability(min(1.0, max(0.0, 0.35 * y + rng.normal(0.4, 0.2)))) for y in labels]
    a = bootstrap_auroc_ci(labels, scores)
    b = bootstrap_auroc_ci(labels, scores)
    assert a == b
    assert a[0] <= auroc(labels, scores) <= a[1]
    assert 0.0 <= a[0] < a[1] <= 1.0
    assert bootstrap_auroc_ci(labels, scores, seed=1) != a
    assert bootstrap_auroc_ci([1, 1], [0.2, 0.3]) is None


def _bootstrap_reference(labels, scores, resamples, seed):
    """The documented bootstrap, by brute force: the same default_rng(seed) draws
    (positives, then negatives, each with replacement), each resample scored by
    sklearn's roc_auc_score, which counts a tied pair one half."""
    y = np.asarray(labels)
    s = np.asarray(scores, dtype=float)
    pos, neg = s[y == 1], s[y == 0]
    rng = np.random.default_rng(seed)
    aucs = []
    for _ in range(resamples):
        p = pos[rng.integers(0, len(pos), len(pos))]
        q = neg[rng.integers(0, len(neg), len(neg))]
        aucs.append(roc_auc_score([1] * len(p) + [0] * len(q), np.concatenate([p, q])))
    lo, hi = np.percentile(aucs, [2.5, 97.5])
    return [round(float(lo), 4), round(float(hi), 4)]


@pytest.mark.parametrize("levels", [2, 3, 5])
def test_bootstrap_handles_ties_like_sklearn(levels):
    # Heavily tied scores (2 to 5 distinct values), the case of saturated 0.000000
    # and 1.000000 outputs: a wrong tie weight in bootstrap_auroc_ci moves the interval.
    rng = np.random.default_rng(100 + levels)
    labels, scores = _random_case(rng, 70, levels)
    for seed in (1, 20261007):
        got = bootstrap_auroc_ci(labels, scores, resamples=200, seed=seed)
        assert got == _bootstrap_reference(labels, scores, 200, seed)


def test_bootstrap_of_all_tied_scores_is_one_half():
    labels = [0, 1] * 20
    assert bootstrap_auroc_ci(labels, [0.5] * 40, resamples=50) == [0.5, 0.5]


def test_manifest_hash_is_order_free_and_label_sensitive():
    a = [("negative/a.png", "11", 0), ("positive/b.png", "22", 1)]
    assert manifest_sha256(a) == manifest_sha256(list(reversed(a)))
    assert manifest_sha256(a) != manifest_sha256([("negative/a.png", "11", 1), ("positive/b.png", "22", 1)])


def test_meta_hash_ignores_crlf_only():
    lf = b'{\n  "threshold": 0.5\n}\n'
    assert meta_bytes_sha256(lf) == meta_bytes_sha256(lf.replace(b"\n", b"\r\n"))
    assert meta_bytes_sha256(lf) != meta_bytes_sha256(lf.replace(b"0.5", b"0.6"))


def test_predictions_round_trip_including_crlf(tmp_path):
    rows = [("positive/b,1.png", "ab" * 32, 1, 0.1234567), ("negative/a.png", "cd" * 32, 0, 0.5)]
    path = tmp_path / "predictions.csv"
    write_predictions(path, rows)
    text = path.read_bytes()
    assert b"\r\n" not in text
    assert text.splitlines()[0] == b"relative_path,file_sha256,label,probability"
    back = read_predictions(path)
    assert back == [("negative/a.png", "cd" * 32, 0, 0.5), ("positive/b,1.png", "ab" * 32, 1, 0.123457)]
    path.write_bytes(text.replace(b"\n", b"\r\n"))  # a Windows checkout with core.autocrlf
    assert read_predictions(path) == back


def test_predictions_reject_bad_rows(tmp_path):
    path = tmp_path / "predictions.csv"
    path.write_text("relative_path,file_sha256,label,probability\nx.png,aa,2,0.5\n", encoding="utf-8")
    with pytest.raises(ValueError):
        read_predictions(path)
    path.write_text("relative_path,file_sha256,label,probability\nx.png,aa,1,1.5\n", encoding="utf-8")
    with pytest.raises(ValueError):
        read_predictions(path)
    path.write_text("path,sha,label,p\n", encoding="utf-8")
    with pytest.raises(ValueError):
        read_predictions(path)


def test_round_probability_is_what_the_csv_stores():
    for p in (0.0, 1.0, 1 / 3, 0.1234565, 0.9999996):
        assert round_probability(p) == float(f"{p:.6f}")
        assert not math.isnan(round_probability(p))
