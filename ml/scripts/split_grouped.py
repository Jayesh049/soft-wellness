#!/usr/bin/env python3
"""Grouped, stratified train / hold-out split of a rebuilt dataset: writes split.csv.

Input: <root>/imaging/<slug>/manifest.csv (imaging_process.ManifestWriter) and the
"split" object of ml/datasets/<slug>.json. Output, next to the manifest:

  split.csv          path, group, label, split, cluster (one row per manifest row,
                     sorted by path; split is train, holdout or external)
  split-report.json  the settings, the counts, every merge and why

How the split is made (SEED 20261007, the same split on every run):

 1. Groups.  Each row's group is the dataset's own key (patient, subject, lesion or
    case ID) chosen by the ingest script. Every image of a group lands on one side.
    mergeGroups in the config joins groups that the data shows to be one patient
    under two keys (for example one frame filed under two case numbers, found by
    check_same_frame.py); each entry is {"groups": [...], "reason": "..."}, and a
    group the manifest does not hold stops the split.
 2. Merging.  Groups are merged with union-find when two of their images are
    byte-identical (same SHA-256) or near-duplicates (64-bit DCT pHash within
    nearDuplicateMaxDistance bits, default 6, in any of the 8 rotations and mirror
    images). A merged component is a "cluster"; it is assigned as one unit, so
    exact and near-duplicate copies are always on one side. Byte-identical images
    with different labels stop the split (SplitError): the labels contradict each
    other. A cluster that merges several groups and holds more than
    maxMergedClusterShare of the images (default 5%) also stops it: on that modality
    the hash cannot tell look-alikes from copies, and someone has to decide.
 3. Strata.  Each cluster is "negative", "positive" or "mixed" by the labels of its
    images, optionally combined with extra fields of the manifest (stratifyByExtra,
    for example the GBM/LGG cohort). Within each stratum the clusters are sorted,
    shuffled with random.Random("20261007:<stratum>") and the first
    round(holdoutFraction x clusters) (half up; at least one when the stratum has two
    or more) go to the hold-out, counting the groups fixed by fixedHoldoutGroups.
    fixedTrainGroups pin groups to training. Rows of externalSources go to
    "external" (an external test set, never trained on).
 4. Checks.  Refuses (SplitError, nothing written) when any group, cluster, SHA-256 or
    near-duplicate pair would straddle the split, when a fixed group's cluster is
    pinned to both sides, or when the hold-out lacks a class.

The hold-out is never used for training, early stopping, threshold choice or model
selection: train_imaging_transfer.py reads only the "train" rows and carves its
validation split from their clusters.

Usage:
  python ml/scripts/split_grouped.py --slug skin-cancer            # write split.csv
  python ml/scripts/split_grouped.py --slug skin-cancer --dry-run  # counts only
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import random
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from imaging_common import (  # noqa: E402
    SPLIT_COLUMNS,
    imaging_data_root,
    load_dataset_config,
    manifest_csv_path,
    split_csv_path,
    split_report_path,
)
from imaging_process import near_pairs, read_manifest  # noqa: E402

SEED = 20261007
DEFAULT_HOLDOUT_FRACTION = 0.2
DEFAULT_MAX_DISTANCE = 6
DEFAULT_MAX_MERGED_SHARE = 0.05
EXAMPLES = 20


class SplitError(RuntimeError):
    """The split cannot be made honestly with these settings; nothing was written."""


class UnionFind:
    """Union-find over string keys; the smallest key of a component is its root (deterministic)."""

    def __init__(self, keys: list[str]):
        self.parent = {k: k for k in keys}

    def find(self, k: str) -> str:
        root = k
        while self.parent[root] != root:
            root = self.parent[root]
        while self.parent[k] != root:
            self.parent[k], k = root, self.parent[k]
        return root

    def union(self, a: str, b: str) -> bool:
        ra, rb = self.find(a), self.find(b)
        if ra == rb:
            return False
        lo, hi = sorted((ra, rb))
        self.parent[hi] = lo
        return True


def _phash_matrix(rows: list[dict]) -> tuple[np.ndarray, np.ndarray]:
    """(identity hash per row, all orientations per row) as uint64 arrays."""
    variants = []
    for r in rows:
        hexes = r["extra"].get("phash8") or [r["phash"]]
        variants.append([int(h, 16) for h in hexes] + [int(hexes[0], 16)] * (8 - len(hexes)))
    mat = np.array(variants, dtype=np.uint64).reshape(len(rows), 8)
    return mat[:, 0].copy(), mat


def merge_clusters(rows: list[dict], max_distance: int, merge_groups: list[list[str]] | None = None) -> tuple[list[str], dict[str, Any]]:
    """The cluster (merged group) of every row, and what was merged and why."""
    groups = sorted({r["group"] for r in rows})
    uf = UnionFind(groups)
    configured = []
    for k, entry in enumerate(merge_groups or []):
        gs = sorted(set(entry))
        unknown = [g for g in gs if g not in uf.parent]
        if len(gs) < 2 or unknown:
            raise SplitError(f"mergeGroups entry {k} needs two or more groups of the manifest; got {gs}, unknown {unknown}")
        for g in gs[1:]:
            uf.union(gs[0], g)
        configured.append(gs)
    by_sha: dict[str, list[int]] = defaultdict(list)
    for i, r in enumerate(rows):
        by_sha[r["sha256"]].append(i)
    conflicts = []
    exact_pairs = 0
    for idxs in by_sha.values():
        if len(idxs) < 2:
            continue
        labels = {rows[i]["label"] for i in idxs}
        if len(labels) > 1:
            conflicts.append([rows[i]["path"] for i in idxs])
        for i in idxs[1:]:
            exact_pairs += 1
            uf.union(rows[idxs[0]]["group"], rows[i]["group"])
    if conflicts:
        raise SplitError(
            f"{len(conflicts)} byte-identical image set(s) carry different labels, so the labels contradict each other; "
            f"drop or fix them in the ingest script first. Examples: {conflicts[:5]}"
        )

    near = []
    cross_label = []
    pair_cap = max(100_000, 20 * len(rows))
    if max_distance >= 0 and len(rows) > 1:
        ident, allv = _phash_matrix(rows)
        seen: set[tuple[int, int]] = set()
        for i, j, d in near_pairs(ident, allv, max_distance):
            if i == j:
                continue
            a, b = (i, j) if i < j else (j, i)
            if (a, b) in seen:
                continue
            seen.add((a, b))
            if len(seen) > pair_cap:
                raise SplitError(
                    f"more than {pair_cap:,} image pairs lie within {max_distance} bits of each other: on this modality "
                    "the pHash does not separate copies from look-alikes. Report it; do not lower the distance without a decision."
                )
            ga, gb = rows[a]["group"], rows[b]["group"]
            if ga == gb:
                continue
            uf.union(ga, gb)
            near.append((a, b, d))
            if rows[a]["label"] != rows[b]["label"]:
                cross_label.append({"a": rows[a]["path"], "b": rows[b]["path"], "distance": d})
    cluster_of = [uf.find(r["group"]) for r in rows]
    members: dict[str, set[str]] = defaultdict(set)
    for r, c in zip(rows, cluster_of):
        members[c].add(r["group"])
    merged = {c: sorted(g) for c, g in members.items() if len(g) > 1}
    info = {
        "configuredMerges": configured,
        "exactDuplicatePairs": exact_pairs,
        "nearDuplicatePairsAcrossGroups": len(near),
        "crossLabelNearDuplicatePairs": len(cross_label),
        "crossLabelNearDuplicateExamples": cross_label[:EXAMPLES],
        "mergedClusters": len(merged),
        "groupsInMergedClusters": sum(len(g) for g in merged.values()),
        "mergedClusterExamples": [{"cluster": c, "groups": g[:10], "groupCount": len(g)} for c, g in sorted(merged.items())[:EXAMPLES]],
        "_near": near,
    }
    return cluster_of, info


def _strata(rows: list[dict], cluster_of: list[str], stratify_extra: list[str]) -> dict[str, str]:
    labels: dict[str, set[int]] = defaultdict(set)
    extras: dict[str, dict[str, set[str]]] = defaultdict(lambda: defaultdict(set))
    for r, c in zip(rows, cluster_of):
        labels[c].add(r["label"])
        for key in stratify_extra:
            extras[c][key].add(str(r["extra"].get(key, "")))
    out = {}
    for c, ls in labels.items():
        name = "mixed" if len(ls) > 1 else ("positive" if 1 in ls else "negative")
        for key in stratify_extra:
            vals = extras[c][key]
            name += f"|{key}=" + (next(iter(vals)) if len(vals) == 1 else "mixed")
        out[c] = name
    return out


def assign(
    strata: dict[str, str],
    fraction: float,
    seed: int,
    forced: dict[str, str],
) -> dict[str, str]:
    """cluster -> "train" | "holdout"; `forced` pins clusters to a side."""
    by_stratum: dict[str, list[str]] = defaultdict(list)
    for c, s in strata.items():
        by_stratum[s].append(c)
    out: dict[str, str] = {}
    for stratum in sorted(by_stratum):
        clusters = sorted(by_stratum[stratum])
        n = len(clusters)
        target = int(fraction * n + 0.5) if n >= 2 else 0
        if n >= 2 and fraction > 0:
            target = max(1, target)
        pinned_hold = [c for c in clusters if forced.get(c) == "holdout"]
        free = [c for c in clusters if c not in forced]
        random.Random(f"{seed}:{stratum}").shuffle(free)
        take = max(0, target - len(pinned_hold))
        hold = set(pinned_hold) | set(free[:take])
        for c in clusters:
            out[c] = "holdout" if c in hold else "train"
    return out


def make_split(
    rows: list[dict],
    *,
    fraction: float = DEFAULT_HOLDOUT_FRACTION,
    seed: int = SEED,
    max_distance: int = DEFAULT_MAX_DISTANCE,
    fixed_holdout_groups: list[str] | None = None,
    fixed_train_groups: list[str] | None = None,
    external_sources: list[str] | None = None,
    stratify_extra: list[str] | None = None,
    max_merged_share: float = DEFAULT_MAX_MERGED_SHARE,
    merge_groups: list[list[str]] | None = None,
) -> tuple[list[tuple[str, str, int, str, str]], dict[str, Any]]:
    """(split rows (path, group, label, split, cluster) sorted by path, report)."""
    if not rows:
        raise SplitError("the manifest is empty")
    if not 0 < fraction < 1:
        raise SplitError(f"holdoutFraction must be between 0 and 1, got {fraction}")
    rows = sorted(rows, key=lambda r: r["path"])
    paths = [r["path"] for r in rows]
    if len(set(paths)) != len(paths):
        raise SplitError("the manifest lists a path twice")
    for r in rows:
        if r["label"] not in (0, 1) or not str(r["group"]).strip():
            raise SplitError(f"{r['path']}: label must be 0/1 and group non-empty")
    external = set(external_sources or [])
    ext_rows = [r for r in rows if r["extra"].get("source") in external]
    main_rows = [r for r in rows if r["extra"].get("source") not in external]
    if not main_rows:
        raise SplitError("every row belongs to an external source; nothing to split")

    cluster_of, info = merge_clusters(main_rows, max_distance, merge_groups)
    near = info.pop("_near")
    sizes = Counter(cluster_of)
    groups_in = defaultdict(set)
    for r, c in zip(main_rows, cluster_of):
        groups_in[c].add(r["group"])
    merged_sizes = {c: n for c, n in sizes.items() if len(groups_in[c]) > 1}
    largest = max(merged_sizes.items(), key=lambda kv: (kv[1], kv[0]), default=(None, 0))
    share = largest[1] / len(main_rows)
    info["largestMergedCluster"] = {
        "cluster": largest[0],
        "images": largest[1],
        "groups": len(groups_in[largest[0]]) if largest[0] else 0,
        "share": round(share, 4),
    }
    if share > max_merged_share:
        raise SplitError(
            f"near-duplicate merging joined {len(groups_in[largest[0]])} groups ({largest[1]} images, {share:.1%} of the data) "
            f"into one cluster at <= {max_distance} bits, above the {max_merged_share:.0%} limit: on this modality the pHash "
            "does not separate copies from look-alikes. Report it; do not lower the distance to make it pass without a decision."
        )

    group_cluster = {r["group"]: c for r, c in zip(main_rows, cluster_of)}
    forced: dict[str, str] = {}
    for side, groups in (("holdout", fixed_holdout_groups or []), ("train", fixed_train_groups or [])):
        for g in groups:
            if g not in group_cluster:
                raise SplitError(f"fixed {side} group {g!r} is not in the manifest")
            c = group_cluster[g]
            if forced.setdefault(c, side) != side:
                raise SplitError(f"cluster {c!r} holds groups pinned to both train and holdout; they are duplicates of each other")

    strata = _strata(main_rows, cluster_of, list(stratify_extra or []))
    side = assign(strata, fraction, seed, forced)

    out = [(r["path"], r["group"], r["label"], side[c], c) for r, c in zip(main_rows, cluster_of)]
    out += [(r["path"], r["group"], r["label"], "external", r["group"]) for r in ext_rows]
    out.sort(key=lambda t: t[0])
    verify(out, main_rows, cluster_of, near)
    held = Counter(t[2] for t in out if t[3] == "holdout")
    if not held[0] or not held[1]:
        raise SplitError(
            f"the hold-out would hold {held[1]} positive and {held[0]} negative images; it needs both classes "
            "(too few groups per class, or fixed groups that leave a class out)"
        )

    report = _report(out, rows, info, strata, side)
    report["externalRows"] = len(ext_rows)
    return out, report


def verify(out: list[tuple[str, str, int, str, str]], rows: list[dict], cluster_of: list[str], near: list[tuple[int, int, int]]) -> None:
    """SplitError unless every group, cluster, SHA-256 and near-duplicate pair is on one side."""
    part_of = {p: s for p, _, _, s, _ in out}
    for kind, key_of in (
        ("group", lambda i: rows[i]["group"]),
        ("cluster", lambda i: cluster_of[i]),
        ("sha256", lambda i: rows[i]["sha256"]),
    ):
        side: dict[str, str] = {}
        for i, r in enumerate(rows):
            s = part_of[r["path"]]
            if side.setdefault(key_of(i), s) != s:
                raise SplitError(f"{kind} {key_of(i)!r} would straddle the split")
    for a, b, _ in near:
        if part_of[rows[a]["path"]] != part_of[rows[b]["path"]]:
            raise SplitError(f"near-duplicates {rows[a]['path']} and {rows[b]['path']} would straddle the split")


def _report(out, rows, info, strata, side) -> dict[str, Any]:
    counts: dict[str, Any] = {}
    for part in ("train", "holdout", "external"):
        sel = [t for t in out if t[3] == part]
        if not sel and part == "external":
            continue
        counts[part] = {
            "images": {str(y): sum(1 for t in sel if t[2] == y) for y in (0, 1)},
            "groupsWithLabel": {str(y): len({t[1] for t in sel if t[2] == y}) for y in (0, 1)},
            "groups": len({t[1] for t in sel}),
            "clusters": len({t[4] for t in sel}),
        }
    by_stratum: dict[str, Counter] = defaultdict(Counter)
    for c, s in strata.items():
        by_stratum[s][side[c]] += 1
    return {
        "counts": counts,
        "strata": {s: dict(v) for s, v in sorted(by_stratum.items())},
        **info,
    }


def print_counts(report: dict[str, Any], slug: str) -> None:
    print(f"\n{slug}: images and groups per class and split")
    print(f"{'split':10} {'label':>5} {'images':>8} {'groups':>8}")
    for part, c in report["counts"].items():
        for y in ("0", "1"):
            print(f"{part:10} {y:>5} {c['images'][y]:8} {c['groupsWithLabel'][y]:8}")
    largest = report.get("largestMergedCluster") or {}
    print(
        f"merged clusters: {report.get('mergedClusters', 0)} (configured mergeGroups {len(report.get('configuredMerges') or [])}; "
        f"largest {largest.get('images', 0)} images, "
        f"{largest.get('groups', 0)} groups); exact duplicate pairs {report.get('exactDuplicatePairs', 0)}; "
        f"near-duplicate pairs across groups {report.get('nearDuplicatePairsAcrossGroups', 0)} "
        f"({report.get('crossLabelNearDuplicatePairs', 0)} with different labels)"
    )


def _write_split(path: Path, out: list[tuple[str, str, int, str, str]]) -> str:
    tmp = path.with_name(path.name + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(SPLIT_COLUMNS)
        for t in out:
            w.writerow(t)
    data = tmp.read_bytes()
    tmp.replace(path)
    return hashlib.sha256(data).hexdigest()


def split_settings(slug: str) -> dict[str, Any]:
    """The "split" object of ml/datasets/<slug>.json with defaults filled in."""
    cfg = (load_dataset_config(slug) or {}).get("split") or {}
    return {
        "fraction": float(cfg.get("holdoutFraction", DEFAULT_HOLDOUT_FRACTION)),
        "seed": int(cfg.get("seed", SEED)),
        "max_distance": int(cfg.get("nearDuplicateMaxDistance", DEFAULT_MAX_DISTANCE)),
        "fixed_holdout_groups": list(cfg.get("fixedHoldoutGroups") or []),
        "fixed_train_groups": list(cfg.get("fixedTrainGroups") or []),
        "external_sources": list(cfg.get("externalSources") or []),
        "stratify_extra": list(cfg.get("stratifyByExtra") or []),
        "max_merged_share": float(cfg.get("maxMergedClusterShare", DEFAULT_MAX_MERGED_SHARE)),
        "merge_groups": [list(m["groups"] if isinstance(m, dict) else m) for m in cfg.get("mergeGroups") or []],
    }


def split_slug(slug: str, *, root: str | Path | None = None, write: bool = True, **overrides: Any) -> dict[str, Any]:
    """Split one slug with its config (overrides win) and write split.csv and split-report.json."""
    settings = {**split_settings(slug), **{k: v for k, v in overrides.items() if v is not None}}
    mpath = manifest_csv_path(slug, root)
    if not mpath.exists():
        raise SplitError(f"{slug}: no manifest at {mpath}")
    manifest_bytes = mpath.read_bytes()
    rows = read_manifest(mpath)
    out, report = make_split(rows, **settings)
    report = {
        "slug": slug,
        "createdAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
        "settings": {k: v for k, v in settings.items()},
        "manifestSha256": hashlib.sha256(manifest_bytes).hexdigest(),
        "manifestRows": len(rows),
        **report,
    }
    if write:
        report["splitSha256"] = _write_split(split_csv_path(slug, root), out)
        rpath = split_report_path(slug, root)
        tmp = rpath.with_name(rpath.name + ".tmp")
        with tmp.open("w", encoding="utf-8", newline="\n") as f:
            f.write(json.dumps(report, indent=2) + "\n")
        tmp.replace(rpath)
    return report


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Grouped, stratified train/hold-out split (split.csv)")
    ap.add_argument("--slug", required=True)
    ap.add_argument("--data-root", default=None, help="default: IMAGING_DATA_ROOT or C:\\SoftWellnessData")
    ap.add_argument("--fraction", type=float, default=None, help="hold-out fraction of groups (default: the dataset config, else 0.2)")
    ap.add_argument("--max-distance", type=int, default=None, help="pHash near-duplicate distance in bits (default 6)")
    ap.add_argument("--dry-run", action="store_true", help="print the counts, write nothing")
    args = ap.parse_args(argv)
    imaging_data_root(args.data_root)
    try:
        report = split_slug(
            args.slug,
            root=args.data_root,
            write=not args.dry_run,
            fraction=args.fraction,
            max_distance=args.max_distance,
        )
    except SplitError as exc:
        print(f"split REFUSED for {args.slug}: {exc}", file=sys.stderr)
        return 1
    print_counts(report, args.slug)
    if args.dry_run:
        print("dry run: nothing written")
    else:
        print(f"wrote {split_csv_path(args.slug, args.data_root)} (sha256 {report['splitSha256'][:12]}) and split-report.json")
    return 0


if __name__ == "__main__":
    sys.exit(main())
