#!/usr/bin/env python3
"""The frame of one dataset ingest: what every ml/scripts/ingest/<slug>.py builds on.

    from imaging_ingest import Ingest
    with Ingest("skin-cancer", log_label="ingest:skin-cancer") as job:
        meta = job.download(url, "HAM10000_metadata.csv", why="labels and lesion_id")
        ...read the labels and groups from the dataset's own metadata, check them...
        with job.remote_zip(zip_url, why="images part 1") as rz:
            for member, data in rz.iter_read(names):
                job.add_file(f"{image_id}.jpg", data, name=member.name, source_member=member.name,
                             group=lesion_id, label=1, extra={"dx": dx, "dx_type": dx_type})
        job.finish(verified={"labels": "...what was checked...", "group": "..."})
    # then: python ml/scripts/split_grouped.py --slug skin-cancer
    #       python ml/scripts/check_duplicate_leakage.py --layout split --slug skin-cancer
    #       python ml/scripts/check_shortcut_leakage.py --layout split --slug skin-cancer

What it enforces:
  * ml/datasets/<slug>.json must exist; a slug whose status is "waiting-for-access"
    or "no-acceptable-dataset" is refused (alzheimers, covid-19).
  * images are processed by imaging_process (the slug's ProcessingSpec) into
    <root>/imaging/<slug>/images/, one manifest.csv row each;
  * every download goes to <root>/_tmp/<slug>/, passes the disk guard, is logged,
    and the folder is emptied by finish() (and by close() after an error);
  * every dropped image is counted with its reason (drop()), never skipped
    silently; masks and unreadable files are counted by add()/add_file();
  * finish() writes source.json: sources, revisions, bytes fetched, kept and
    dropped counts, what the script verified, the processing spec and versions.
"""
from __future__ import annotations

import shutil
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fetch_remote import (  # noqa: E402
    FetchLog,
    LocalZip,
    RemoteZip,
    download_file,
    free_bytes,
    hf_download,
    make_session,
    open_zip,
)
from imaging_common import check_slug, ensure_data_root, load_dataset_config, tmp_root  # noqa: E402
from imaging_process import (  # noqa: E402
    ManifestWriter,
    MaskImage,
    ProcessingSpec,
    SourcePixels,
    UnsupportedImage,
    load_pixels,
    write_source_json,
)

REFUSED_STATUSES = ("waiting-for-access", "no-acceptable-dataset")
EXAMPLES = 20


class IngestRefused(RuntimeError):
    """The dataset config forbids this ingest (no config, or a status that waits for a decision)."""


class Ingest:
    def __init__(
        self,
        slug: str,
        *,
        log_label: str | None = None,
        resume: bool = False,
        root: str | Path | None = None,
        session: Any = None,
        log: FetchLog | None = None,
        config: dict[str, Any] | None = None,
    ):
        """`config` replaces ml/datasets/<slug>.json, for scratch slugs only (a leading "_")."""
        self.slug = check_slug(slug)
        if config is not None and not slug.startswith("_"):
            raise IngestRefused(f"{slug}: a real slug takes its config from ml/datasets/{slug}.json, not from code")
        cfg = config if config is not None else load_dataset_config(slug)
        if not cfg:
            raise IngestRefused(f"{slug}: ml/datasets/{slug}.json is missing")
        if cfg.get("status") in REFUSED_STATUSES:
            raise IngestRefused(f"{slug}: status is {cfg['status']!r}; {cfg.get('decision', '')}")
        self.config = cfg
        self.spec = ProcessingSpec.from_config(cfg.get("processing") or {})
        self.root = ensure_data_root(root)
        self._root_arg = root
        sources = cfg.get("sources") or []
        # The manifest first: an existing manifest without resume=True stops here, before
        # anything else (the _tmp folder, the log) is created.
        self.writer = ManifestWriter(slug, self.spec, root=root, resume=resume, source=sources[0]["id"] if sources else "")
        self.tmp = tmp_root(root) / slug
        self.tmp.mkdir(parents=True, exist_ok=True)
        self.log = log or FetchLog.for_label(log_label or f"ingest-{slug}")
        self.session = session or make_session()
        # A resumed run starts from the rows already in manifest.csv, so source.json's kept
        # counts cover the whole manifest; dropped counts cover what this run walked over.
        self.kept: Counter = Counter(self.writer.existing_labels)
        self.dropped: Counter = Counter()
        self.drop_examples: dict[str, list[str]] = defaultdict(list)
        self.fetched: list[dict[str, Any]] = []
        self.notes: list[str] = []
        self.revisions: dict[str, str] = {}
        self.started = datetime.now(tz=timezone.utc).isoformat(timespec="seconds")
        self._finished = False

    # -- config --

    def source(self, source_id: str) -> dict[str, Any]:
        for s in self.config.get("sources") or []:
            if s.get("id") == source_id:
                return s
        raise KeyError(f"{self.slug}: no source {source_id!r} in ml/datasets/{self.slug}.json")

    # -- fetching (all logged, all disk-guarded) --

    def download(self, url: str, name: str, *, why: str, expected_size: int | None = None, checksum: tuple[str, str] | None = None) -> Path:
        dest = download_file(url, self.tmp / name, expected_size=expected_size, checksum=checksum, session=self.session, log=self.log, why=why)
        self.fetched.append({"url": url, "bytes": dest.stat().st_size, "how": "whole file", "why": why})
        return dest

    def remote_zip(self, url: str, *, why: str, expected_size: int | None = None, checksum: tuple[str, str] | None = None) -> RemoteZip | LocalZip:
        z = open_zip(url, tmp_dir=self.tmp, expected_size=expected_size, checksum=checksum, session=self.session, log=self.log, why=why)
        self.fetched.append({"url": url, "how": "range reads" if isinstance(z, RemoteZip) else "whole archive (deleted on close)", "why": why, "_zip": z})
        return z

    def hf_file(self, repo_id: str, path: str, *, revision: str, why: str) -> Path:
        dest = self.tmp / path.replace("/", "__")
        hf_download(repo_id, path, dest, revision=revision, session=self.session, log=self.log, why=why)
        self.revisions[repo_id] = revision
        self.fetched.append({"url": f"hf://{repo_id}@{revision}/{path}", "bytes": dest.stat().st_size, "how": "whole file", "why": why})
        return dest

    def discard(self, path: str | Path) -> None:
        """Delete a processed temporary file now (do not wait for finish())."""
        p = Path(path)
        if p.exists() and self.tmp in p.resolve().parents:
            p.unlink()

    # -- images --

    def add(self, rel: str, pixels: SourcePixels, **kwargs: Any) -> dict[str, Any] | None:
        """ManifestWriter.add(); a mask or an unreadable image is counted as dropped, not raised."""
        try:
            row = self.writer.add(rel, pixels, **kwargs)
        except MaskImage as exc:
            self.drop("segmentation mask (two pixel values or fewer)", example=f"{kwargs.get('source_member')}: {exc}")
            return None
        except UnsupportedImage as exc:
            self.drop("unreadable or flat image", example=f"{kwargs.get('source_member')}: {exc}")
            return None
        self.kept[row["label"]] += 1
        return row

    def add_file(self, rel: str, data: bytes | str | Path, *, name: str | None = None, **kwargs: Any) -> dict[str, Any] | None:
        try:
            pixels = load_pixels(data, name=name)
        except MaskImage as exc:
            self.drop("segmentation mask (two pixel values or fewer)", example=f"{kwargs.get('source_member')}: {exc}")
            return None
        except UnsupportedImage as exc:
            self.drop("unreadable or flat image", example=f"{kwargs.get('source_member')}: {exc}")
            return None
        return self.add(rel, pixels, **kwargs)

    def has(self, rel: str) -> bool:
        return self.writer.has(rel)

    def drop(self, reason: str, n: int = 1, *, example: str | None = None) -> None:
        self.dropped[reason] += n
        if example and len(self.drop_examples[reason]) < EXAMPLES:
            self.drop_examples[reason].append(example)

    def note(self, text: str) -> None:
        self.notes.append(text)

    # -- end --

    def _clean_tmp(self) -> None:
        for item in self.fetched:
            z = item.pop("_zip", None)
            if z is not None:
                try:
                    z.close()
                except Exception:  # noqa: BLE001 - closing twice is harmless
                    pass
                if isinstance(z, RemoteZip):
                    item["bytes"] = z.bytes_fetched
                    item["requests"] = z.requests
        if self.tmp.exists():
            shutil.rmtree(self.tmp, ignore_errors=True)
            self.log.command(f"delete {self.tmp}", "temporary downloads of this ingest", "deleted")

    def finish(self, *, verified: dict[str, str], extra: dict[str, Any] | None = None) -> Path:
        """Close the manifest, empty _tmp/<slug>, write source.json. `verified` says what was checked against the data."""
        if not verified or not all(isinstance(v, str) and v.strip() for v in verified.values()):
            raise ValueError("finish() needs verified={'labels': ..., 'group': ...} describing what was checked in the data")
        self.writer.close()
        self._clean_tmp()
        if self.writer.resumed_rows:
            self.notes.append(
                f"resumed: {self.writer.resumed_rows} manifest rows came from an earlier run and are included in kept; "
                "dropped counts cover only the items this run read"
            )
        payload = {
            "startedAt": self.started,
            "sources": [{"id": s.get("id"), "licence": s.get("licence"), "landingUrl": s.get("landingUrl")} for s in self.config.get("sources") or []],
            "revisions": self.revisions,
            "fetched": self.fetched,
            "kept": {"positive": self.kept[1], "negative": self.kept[0], "total": self.kept[1] + self.kept[0]},
            "manifestRows": len(self.writer.paths),
            "dropped": dict(self.dropped),
            "dropExamples": {k: v for k, v in self.drop_examples.items()},
            "verified": verified,
            "notes": self.notes,
            "freeBytesAfter": free_bytes(self.root),
            **(extra or {}),
        }
        out = write_source_json(self.slug, payload, spec=self.spec, root=self._root_arg)
        self.log.command(
            f"ingest {self.slug} finished",
            "manifest.csv and source.json written",
            f"kept {self.kept[1]} positive + {self.kept[0]} negative, dropped {dict(self.dropped)}",
        )
        self._finished = True
        return out

    def close(self) -> None:
        """After an error: close the manifest (rows so far stay, resume=True continues) and empty _tmp/<slug>."""
        if not self._finished:
            self.writer.close()
            self._clean_tmp()

    def __enter__(self) -> Ingest:
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()
