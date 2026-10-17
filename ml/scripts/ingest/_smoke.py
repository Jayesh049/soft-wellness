#!/usr/bin/env python3
"""Smoke test of the Phase 4b foundation on a few real files. NOT an ingest.

Reads, into the scratch slug "_smoke" (a leading "_" keeps it out of every
all-slug run):
  A. 12 members of GRAZPEDWRI-DX images_part1.zip (figshare file 34268828, about
     4 GB), by HTTP Range through figshare's redirect to S3: the central directory,
     then 12 PNGs of median size from 6 patients. Nothing else of the zip is fetched.
  B. One BraTS-TCGA patient (MedOtter/BraTS-TCGA, dataset/lgg/TCGA-CS-4942): the
     FLAIR volume and its tumour mask, per file, pinned to one commit; axial slices
     at relative positions 0.2 to 0.8, every third one, labelled from the mask as the
     brain-tumor plan says (positive at 50 or more tumour pixels, negative when empty,
     dropped in between).

The X-ray labels in A are PLACEHOLDERS (alternating by patient): this smoke test
does not read GRAZPEDWRI-DX's label files, so these images must never be trained
on. Delete <root>/imaging/_smoke after the run.

    python ml/scripts/ingest/_smoke.py
    python ml/scripts/split_grouped.py --slug _smoke --fraction 0.34
    python ml/scripts/check_duplicate_leakage.py --layout split --slug _smoke
    python ml/scripts/check_shortcut_leakage.py --layout split --slug _smoke

It is also the shortest worked example of an ml/scripts/ingest/<slug>.py: a real
ingest takes its config from ml/datasets/<slug>.json (Ingest(slug) without config=),
reads its labels and groups from the dataset's own metadata, and passes what it
checked to finish(verified=...).
"""
from __future__ import annotations

import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fetch_remote import free_bytes, hf_list, hf_revision  # noqa: E402
from imaging_ingest import Ingest  # noqa: E402
from imaging_process import load_pixels, load_volume, slice_positions, volume_slice, volume_window  # noqa: E402

GRAZ_ZIP = "https://ndownloader.figshare.com/files/34268828"
BRATS = "MedOtter/BraTS-TCGA"
BRATS_PATIENT = "dataset/lgg/TCGA-CS-4942"
MIN_TUMOUR_PIXELS = 50
CONFIG = {
    "slug": "_smoke",
    "status": "smoke-test",
    "sources": [
        {"id": "grazpedwri-dx", "licence": "CC BY 4.0", "landingUrl": "https://figshare.com/articles/dataset/14825193"},
        {"id": "brats-tcga", "licence": "CC BY 3.0", "landingUrl": "https://huggingface.co/datasets/MedOtter/BraTS-TCGA"},
    ],
    "processing": {"channels": "L", "format": "PNG", "window": {"mode": "percentile", "low": 0.5, "high": 99.5}},
}


def pick_median_members(members, patients: int = 6, per_patient: int = 2):
    """Members of median compressed size, at most `per_patient` from each of `patients` patients."""
    ordered = sorted(members, key=lambda m: (m.compressed_size, m.name))
    mid = len(ordered) // 2
    walk = [mid] + [i for d in range(1, len(ordered)) for i in (mid - d, mid + d) if 0 <= i < len(ordered)]
    chosen: dict[str, list] = {}
    for m in (ordered[i] for i in walk):
        pid = Path(m.name).name.split("_")[0]
        if not pid.isdigit():
            continue
        if pid not in chosen and len(chosen) >= patients:
            continue
        if len(chosen.get(pid, [])) < per_patient:
            chosen.setdefault(pid, []).append(m)
        if sum(len(v) for v in chosen.values()) >= patients * per_patient:
            break
    return chosen


def main() -> int:
    t0 = time.time()
    stats: dict = {}
    with Ingest("_smoke", log_label="foundation", config=CONFIG) as job:
        # A. figshare zip, by Range.
        rz = job.remote_zip(GRAZ_ZIP, why="smoke test: GRAZPEDWRI-DX images_part1.zip central directory and 12 members")
        pngs = [m for m in rz.members if not m.is_dir and m.name.lower().endswith(".png")]
        cd_requests, cd_bytes = rz.requests, rz.bytes_fetched
        chosen = pick_median_members(pngs)
        order = sorted(chosen)
        stats["zip"] = {
            "bytes": rz.size,
            "entries": len(rz.members),
            "pngMembers": len(pngs),
            "finalHost": rz.final_url.split("/")[2],
            "centralDirectoryRequests": cd_requests,
            "centralDirectoryBytes": cd_bytes,
            "maxLocalHeaderOffset": max(m.offset for m in rz.members),
            "medianCompressedPng": sorted(m.compressed_size for m in pngs)[len(pngs) // 2],
        }
        modes = {}
        names = [m.name for pid in order for m in chosen[pid]]
        for m, data in rz.iter_read(names):
            pid = Path(m.name).name.split("_")[0]
            src = load_pixels(data, name=m.name)
            modes[src.mode] = modes.get(src.mode, 0) + 1
            job.add(
                f"graz/{Path(m.name).stem}.png",
                src,
                source_member=f"images_part1.zip:{m.name}",
                group=f"graz-{pid}",
                label=order.index(pid) % 2,  # PLACEHOLDER, not a diagnosis
                source="grazpedwri-dx",
                extra={"placeholderLabel": True},
            )
        stats["zip"]["sourceModes"] = modes
        stats["zip"]["memberBytesFetched"] = rz.bytes_fetched - cd_bytes

        # B. Hugging Face, per file.
        rev = hf_revision(BRATS)
        files = hf_list(BRATS, BRATS_PATIENT, revision=rev)
        flair = next(f for f in files if f.path.endswith("_flair.nii.gz"))
        masks = [f for f in files if f.path.endswith("_GlistrBoost_ManuallyCorrected.nii.gz")] or [
            f for f in files if f.path.endswith("_GlistrBoost.nii.gz")
        ]
        fpath = job.hf_file(BRATS, flair.path, revision=rev, why="smoke test: one FLAIR volume")
        mpath = job.hf_file(BRATS, masks[0].path, revision=rev, why="smoke test: its tumour mask")
        vol, mask = load_volume(fpath), load_volume(mpath)
        if vol.data.shape != mask.data.shape:
            raise SystemExit(f"FLAIR {vol.data.shape} and mask {mask.data.shape} differ")
        window = volume_window(vol, job.spec.window)
        for z in slice_positions(vol.data.shape[2], (0.2, 0.8), step=3):
            tumour = int((mask.data[:, :, z] != 0).sum())
            if 0 < tumour < MIN_TUMOUR_PIXELS:
                job.drop("fewer than 50 tumour pixels on the slice", example=f"z={z}: {tumour}")
                continue
            job.add(
                f"brats/TCGA-CS-4942_z{z:03d}.png",
                volume_slice(vol, z),
                source_member=f"{BRATS}@{rev[:12]}:{flair.path}#z={z}",
                group="TCGA-CS-4942",
                label=1 if tumour else 0,
                source="brats-tcga",
                window=window,
                extra={"tumourPixels": tumour, "cohort": "lgg"},
            )
        job.discard(fpath)
        job.discard(mpath)
        stats["brats"] = {
            "revision": rev,
            "flair": [flair.path, flair.size],
            "mask": [masks[0].path, masks[0].size],
            "shape": list(vol.data.shape),
            "dtype": vol.source_dtype,
            "window": [round(window[0], 3), round(window[1], 3)],
        }
        out = job.finish(
            verified={
                "labels": "X-ray labels are placeholders (smoke test only); FLAIR slice labels counted from the mask volume",
                "group": "X-ray: 4-digit patient prefix of the file name; FLAIR: the TCGA patient folder",
            },
            extra={"smoke": stats},
        )
        rows = job.writer.paths
    sizes = {}
    for p in sorted(rows):
        part = p.split("/")[1]
        sizes.setdefault(part, []).append((job.writer.dir / p).stat().st_size)
    print(f"source.json: {out}")
    print(f"zip: {stats['zip']}")
    print(f"brats: {stats['brats']}")
    print(f"kept: {dict(job.kept)} dropped: {dict(job.dropped)}")
    for part, vals in sizes.items():
        print(f"processed {part}: {len(vals)} images, mean {sum(vals) / len(vals) / 1024:.1f} KiB, max {max(vals) / 1024:.1f} KiB")
    print(f"free bytes after: {free_bytes():,}; elapsed {time.time() - t0:.1f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
