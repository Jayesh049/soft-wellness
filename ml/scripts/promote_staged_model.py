#!/usr/bin/env python3
"""Promote a staged Phase 4c model into service, only when its gate passes.

  python ml/scripts/promote_staged_model.py breast-cancer
  python ml/scripts/promote_staged_model.py breast-cancer --dry-run    # the gate and the plan, nothing written

Steps (any failure after step 2 restores the backup, so a half promotion never stays):
 1. check_staged_gate.run_gate(slug). Any failed condition refuses; nothing changes.
 2. Back up what is replaced: ml/artifacts/imaging/<slug>/{model.torchscript,
    torch-meta.json}, data/imaging-test/<slug>/{metrics.json,predictions.csv,
    duplicates.json,baselines.json and any content check}, imaging_disease_config.json, metrics-summary.json and
    .gitattributes, into ml/artifacts/imaging-staging/<slug>/promotion-backup-<time>/.
 3. Copy the staged model.torchscript and torch-meta.json into
    ml/artifacts/imaging/<slug>/, the staged eval/metrics.json and eval/predictions.csv
    into data/imaging-test/<slug>/, and the new checks/duplicates.json and
    checks/baselines.json (rule 1, compute_baselines.py) from the data root next to
    them, plus the content duplicate check that ml/datasets/<slug>.json names (rule 2),
    if any: build_metrics_summary.py reads those copies for a promoted rebuilt slug,
    and CI has no data root. The staged eval/holdout-subsets.json (holdout_subsets.py),
    when there is one, goes next to metrics.json too, for the model card. Each copy is
    verified by SHA-256.
 4. imaging_disease_config.json: the slug gets "dataLayout": "split" and "rebuilt"
    (the dataset, licence, task wording, split level, model card and artifact hash,
    which the summary and the app read). Its "withdrawn" object (only now, after the
    gate passed), legacy training pin, label audit and old sources move under
    "retired", kept for audit; nothing reads them to decide serving.
 5. .gitattributes: the slug's exemption from Git LFS is removed, so its new
    model.torchscript is committed through Git LFS (the old files were never migrated).
 6. build_metrics_summary.py writes the summary and then --check must pass, and the
    slug's row must be servable with exactly the staged artifact.
 7. write_model_card.py writes docs/model-cards/<slug>.md (Served) and the index.

The sidecar needs no restart: it keys its model cache on the SHA-256 of
model.torchscript and torch-meta.json, so it loads the promoted files on the next
request once the summary marks them servable.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_metrics_summary as summary_mod  # noqa: E402
import check_staged_gate  # noqa: E402
import training_settings as ts  # noqa: E402
import write_model_card  # noqa: E402
from imaging_common import REPO, DATASETS_DIR, checks_dir, imaging_data_root, load_dataset_config  # noqa: E402

LFS_EXEMPTION = "{path} !filter !diff !merge"


@dataclass
class PromotionPaths:
    staging_root: Path = REPO / "ml" / "artifacts" / "imaging-staging"
    art_root: Path = REPO / "ml" / "artifacts" / "imaging"
    test_root: Path = REPO / "data" / "imaging-test"
    config: Path = REPO / "ml" / "scripts" / "imaging_disease_config.json"
    gitattributes: Path = REPO / ".gitattributes"
    cards_dir: Path = REPO / "docs" / "model-cards"
    datasets_dir: Path = DATASETS_DIR
    settings: Path = ts.SETTINGS_PATH
    ledger: Path = ts.LEDGER_PATH
    data_root: Path | None = None

    @property
    def summary(self) -> Path:
        return self.test_root / "metrics-summary.json"

    def summary_paths(self) -> summary_mod.Paths:
        return summary_mod.Paths(art_root=self.art_root, test_root=self.test_root, config=self.config, out=self.summary)

    def card_paths(self) -> write_model_card.CardPaths:
        return write_model_card.CardPaths(
            staging_root=self.staging_root,
            art_root=self.art_root,
            test_root=self.test_root,
            config=self.config,
            cards_dir=self.cards_dir,
            datasets_dir=self.datasets_dir,
            settings=self.settings,
            ledger=self.ledger,
            data_root=self.data_root,
        )


class PromotionRefused(RuntimeError):
    pass


def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _copy_verified(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_name(dst.name + ".promote-tmp")
    shutil.copyfile(src, tmp)
    if _sha(tmp) != _sha(src):
        tmp.unlink()
        raise PromotionRefused(f"copy of {src} is not byte-identical")
    tmp.replace(dst)


def _write_json(path: Path, data: dict) -> None:
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8", newline="\n")
    tmp.replace(path)


def rebuilt_record(slug: str, dataset: dict, wording: dict, meta: dict, model_sha: str, now: str) -> dict:
    """The "rebuilt" object of the config entry: what the summary and the app show about the new model."""
    sources = [s for s in dataset.get("sources") or [] if s.get("role") == "train-and-holdout"]
    if not sources or not dataset.get("task") or not wording.get("name"):
        raise PromotionRefused(f"{slug}: ml/datasets/{slug}.json needs a train-and-holdout source and a task, and task-wording.json a name")
    licences = list(dict.fromkeys(s.get("licence") for s in sources if s.get("licence")))
    return {
        "promotedAt": now,
        "name": wording["name"],
        "task": dataset["task"],
        "dataset": "; ".join(s.get("name") for s in sources if s.get("name")),
        "datasetUrl": sources[0].get("landingUrl"),
        "licence": "; ".join(licences) if licences else None,
        "citation": "; ".join(s.get("citation") for s in sources if s.get("citation")) or None,
        "splitLevel": (dataset.get("group") or {}).get("level"),
        "splitNote": wording.get("splitNote"),
        "positiveLabel": wording.get("positiveLabel") or meta.get("positiveLabel"),
        "negativeLabel": wording.get("negativeLabel") or meta.get("negativeLabel"),
        "neverShow": bool(dataset.get("neverShow")) or any(s.get("neverShow") for s in dataset.get("sources") or []),
        "datasetConfig": f"ml/datasets/{slug}.json",
        "modelCard": f"docs/model-cards/{slug}.md",
        "runId": (meta.get("run") or {}).get("id"),
        "artifactSha256": model_sha,
        "trainingSettingsSha256": meta.get("trainingSettingsSha256"),
    }


def update_config(config: dict, slug: str, rebuilt: dict, today: str) -> dict:
    """The config with the slug promoted: dataLayout split, rebuilt, and the old fields under retired."""
    diseases = config.get("diseases") or []
    entry = next((d for d in diseases if isinstance(d, dict) and d.get("slug") == slug), None)
    if entry is None:
        entry = {"slug": slug}
        diseases.append(entry)
    previous = {k: entry.pop(k) for k in ("withdrawn", "legacyTrainingManifest", "labelAudit", "sources") if k in entry}
    if previous:
        entry["retired"] = {
            "on": today,
            "why": "replaced by the model trained on the rebuilt dataset (Phase 4c); kept for audit, never read to decide serving",
            "previous": previous,
        }
    entry["dataLayout"] = "split"
    entry["rebuilt"] = rebuilt
    config["diseases"] = diseases
    return config


def remove_lfs_exemption(path: Path, slug: str) -> bool:
    """Drop the line that kept the slug's old model out of Git LFS; True when one was removed."""
    if not path.exists():
        return False
    target = LFS_EXEMPTION.format(path=f"ml/artifacts/imaging/{slug}/model.torchscript")
    lines = path.read_text(encoding="utf-8").splitlines()
    kept = [line for line in lines if line.strip() != target]
    if len(kept) == len(lines):
        return False
    path.write_text("\n".join(kept) + "\n", encoding="utf-8", newline="\n")
    return True


def promote(
    slug: str,
    paths: PromotionPaths | None = None,
    *,
    dry_run: bool = False,
    dataset_config: dict | None = None,
    log=print,
) -> int:
    paths = paths or PromotionPaths()
    gate = check_staged_gate.run_gate(
        slug,
        data_root=paths.data_root,
        staging_root=paths.staging_root,
        settings_path=paths.settings,
        ledger_path=paths.ledger,
        dataset_config=dataset_config,
    )
    check_staged_gate.print_result(gate)
    if not gate["passed"]:
        log(f"\nPROMOTION REFUSED for {slug}: the gate failed. Nothing was changed; the model stays not served.")
        return 1

    staged = paths.staging_root / slug
    meta = json.loads((staged / "torch-meta.json").read_text(encoding="utf-8"))
    model_sha = _sha(staged / "model.torchscript")
    dataset = dataset_config if dataset_config is not None else (load_dataset_config(slug) or {})
    wording = ts.load_task_wording(paths.datasets_dir / "task-wording.json").get(slug) or {}
    now = datetime.now(tz=timezone.utc)
    rebuilt = rebuilt_record(slug, dataset, wording, meta, model_sha, now.isoformat(timespec="seconds"))
    root = imaging_data_root(paths.data_root)
    copies = [
        (staged / "model.torchscript", paths.art_root / slug / "model.torchscript"),
        (staged / "torch-meta.json", paths.art_root / slug / "torch-meta.json"),
        (staged / "eval" / "metrics.json", paths.test_root / slug / "metrics.json"),
        (staged / "eval" / "predictions.csv", paths.test_root / slug / "predictions.csv"),
        (checks_dir(slug, root) / "duplicates.json", paths.test_root / slug / "duplicates.json"),
        # Rule 1: the summary checks a promoted rebuilt slug against its tracked baselines.json.
        (checks_dir(slug, root) / summary_mod.BASELINES_FILE, paths.test_root / slug / summary_mod.BASELINES_FILE),
    ]
    content = summary_mod.content_check_file(dataset)
    if content is not None:
        # Rule 2: where the hash verdict is inconclusive, the summary reads the named content check next to metrics.json.
        copies.append((checks_dir(slug, root) / content, paths.test_root / slug / content))
    subsets = staged / "eval" / write_model_card.SUBSETS_FILE
    if subsets.exists():
        # The hold-out subsets the slug's config asks for (holdout_subsets.py); the served card cites this tracked copy.
        copies.append((subsets, paths.test_root / slug / write_model_card.SUBSETS_FILE))
    if dry_run:
        log("\nDRY RUN: the gate passed; promotion would copy:")
        for src, dst in copies:
            log(f"  {src} -> {dst}")
        log(f"and set {slug} in {paths.config} to dataLayout split with rebuilt = {json.dumps(rebuilt, indent=2)}")
        return 0

    backup = staged / f"promotion-backup-{now.strftime('%Y%m%dT%H%M%SZ')}"
    touched = [dst for _, dst in copies] + [paths.config, paths.summary, paths.gitattributes]
    existed: dict[Path, bool] = {}
    backup.mkdir(parents=True, exist_ok=False)
    for i, p in enumerate(touched):
        existed[p] = p.exists()
        if p.exists():
            shutil.copyfile(p, backup / f"{i:02d}-{p.name}")

    def restore() -> None:
        for i, p in enumerate(touched):
            saved = backup / f"{i:02d}-{p.name}"
            if existed[p]:
                shutil.copyfile(saved, p)
            elif p.exists():
                p.unlink()

    try:
        for src, dst in copies:
            _copy_verified(src, dst)
        config = json.loads(paths.config.read_text(encoding="utf-8"))
        _write_json(paths.config, update_config(config, slug, rebuilt, now.date().isoformat()))
        lfs = remove_lfs_exemption(paths.gitattributes, slug)
        built, problems = summary_mod.build(paths.summary_paths())
        if problems:
            raise PromotionRefused("the summary build found problems: " + "; ".join(problems))
        _write_json(paths.summary, built)
        fresh, problems = summary_mod.build(paths.summary_paths())
        on_disk = json.loads(paths.summary.read_text(encoding="utf-8"))
        if problems or summary_mod.stable(fresh) != summary_mod.stable(on_disk):
            raise PromotionRefused("build_metrics_summary.py --check does not pass after the promotion")
        row = built["diseases"].get(slug) or {}
        if row.get("servable") is not True or row.get("artifactSha256") != model_sha:
            raise PromotionRefused(
                f"the summary does not serve the promoted model (servable {row.get('servable')}, reason {row.get('notServedReason')}: {row.get('note')})"
            )
    except BaseException:
        restore()
        log(f"\nPROMOTION FAILED for {slug}; every file was restored from {backup}.")
        raise

    card_paths = paths.card_paths()
    card = write_model_card.write_card(slug, card_paths)
    index = write_model_card.write_index(card_paths)
    log(f"\nPROMOTED {slug}: model {model_sha[:12]} is served (metrics-summary.json servable).")
    log(f"  copied {len(copies)} files (backup of the previous ones: {backup})")
    log(f"  config: dataLayout split, rebuilt task '{rebuilt['name']}'" + ("; Git LFS exemption removed" if lfs else ""))
    log(f"  model card: {card}; index: {index}")
    log(
        "  Next: node scripts/stage-disease-samples.mjs (Validation Lab samples from the new hold-out), then\n"
        "        npx tsx tests/test-evaluation.ts and npx tsx tests/test-predict-honesty.ts"
    )
    return 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Promote a staged Phase 4c model (only when its gate passes)")
    ap.add_argument("slug")
    ap.add_argument("--data-root", default=None)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args(argv)
    paths = PromotionPaths(data_root=Path(args.data_root) if args.data_root else None)
    try:
        return promote(args.slug, paths, dry_run=args.dry_run)
    except PromotionRefused as exc:
        print(f"PROMOTION REFUSED for {args.slug}: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
