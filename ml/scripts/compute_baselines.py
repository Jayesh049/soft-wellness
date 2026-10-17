#!/usr/bin/env python3
"""Non-disease baselines for one rebuilt slug: what simple image and file facts reach on the hold-out.

The user's rule of 2026-10-08: a model trained on rebuilt data is served only when the
LOWER bound of its hold-out AUROC 95% interval is above the hold-out AUROC of the
strongest of these baselines (check_staged_gate.py and build_metrics_summary.py apply
it). This script measures them and writes <data root>/imaging/<slug>/checks/baselines.json.

Feature sets (one baseline each; none of them knows anything about the disease):
  metadata             every manifest.csv field that is not the label or derived from it:
                       the generic file and processing fields (saved and source geometry, bit
                       depth, mode, byte sizes, window, source, slice position) and the slug's
                       own fields in METADATA_EXTRAS and DERIVED_EXTRAS (e.g. age, sex, eye,
                       scanner, site, where a crop sits in the source photograph). Every extra
                       field of manifest.csv must be classified: used, or left out with a reason
                       in LEFT_OUT_FIELDS (the label, anything derived from it, a row
                       identifier). An unclassified field stops the run, so no field can drop
                       out of the bar unseen.
  size-mode            saved width, height, aspect and channels; source width, height, bits
                       and mode; upscaled flag (and the source file's own size and mode
                       where the manifest records them)
  file-size            saved bytes, bytes per pixel, the source file's bytes where recorded
  brightness-contrast  grey-level mean, standard deviation and percentiles, over the whole
                       image and over the non-black foreground
  sharpness            variance of the Laplacian, mean absolute gradient, and the standard
                       deviation of a 7 x 7 high-pass at 128 px (whole image and central disc)
  border-framing       share of black pixels overall and in the outer ring, share of white
                       pixels in the outer ring (white inside the image is content, e.g. a
                       bright FLAIR lesion, not framing), the bounding box and centroid of
                       the non-black foreground
  slice-position       relZ and slice_index where the manifest has them (else not applicable,
                       with the reason build_metrics_summary.NOT_APPLICABLE_REASON)
  saved-image          the processed image's own width, height, aspect, channels, bytes and
                       bytes per pixel: the facts of the image the sidecar receives (the
                       seen part of metadata, size-mode and file-size, so that it stays in
                       the bar when those sets do not count; not a required set)
  colour               mean and standard deviation of the red, green and blue channels, mean
                       and 90th percentile of the pixel saturation, and the red/blue and
                       green/blue mean ratios of the processed image: the colour cast and its
                       spread, which on a colour modality carry the device or the lighting
                       (review:skin-cancer, 2026-10-13: on HAM10000 the cast names the
                       acquisition source and reached hold-out AUROC 0.74, above a bar
                       computed from grey statistics only). Seen and counted. On a slug whose
                       saved images are greyscale (mode L) it is not applicable, with the
                       reason NOT_APPLICABLE_GREY_REASON. Not a required set, because a
                       baselines.json written before 2026-10-13 does not hold it; a slug whose
                       baselines are computed after that date holds it.
  probe:<name>         slug-specific probes (SLUG_PROBES), refitted here
  probe:4b-<file>      the Phase 4b probe files checks/image-probe.json and
                       checks/metadata-probe.json, recorded (not refitted): the best hold-out
                       AUROC of the probe families in them. A 4b probe file that was
                       measured on another split or manifest stops the run (re-run the 4b probe
                       first) instead of being left out. A file binds by the split.csv and
                       manifest.csv SHA-256 it records; a file that records neither binds only
                       when it was written after split.csv was made and names the same hold-out
                       size. Its families the model can see go into probe:4b-<file> (counted),
                       the others into probe:4b-<file>:unseen (recorded, not counted).
                       A slug whose 4b probe files have their own shape (pneumonia, diabetic-
                       retinopathy) names a reader per file in PROBE_READERS; a reader keeps the
                       file's binding fields and only its fitted whole-hold-out families, and a
                       file it names is read even when it is not one of the two files above
                       (pneumonia's checks/pixel-probe.json).

Only features the model can see count toward the bar (the user's decision of 2026-10-08).
The sidecar receives one image and resizes it to the model's input; it never receives
manifest.csv, the source file or anything derived from the pre-crop image. So a feature is
"seen" when it comes from the processed image the model receives (its own geometry, its
bytes at the pipeline's fixed size and encoder settings, which measure only the
compressibility of its pixels, and every statistic of its pixels) and "unseen" when it is a
fact of the source file (size, format, bytes, mode, bit depth), of the photographer's framing
(the authors' fundus-box margins, where the disc sat in the source photograph), of the
dataset's fields (age, sex, eye, scanner, site, quality score) or of the processing record
(slice position, intensity window, crop rule). Every feature must be classified
(SEEN_FEATURES, unseen_features; an unclassified one stops the run), and every family of a
recorded 4b probe file too (FAMILY_VISIBILITY, by the family's short name). A feature set is
counted only when every feature in it is seen; otherwise it is computed and recorded as a
known data quirk with "visibleToModel": false and a notCountedReason that begins
build_metrics_summary.UNSEEN_REASON_PREFIX, the only reason the rule accepts for a standard
set. A caveat states the strongest unseen baseline when it is above the bar, so the model
card shows the quirk beside the bar.

A probe that measures the disease itself may be recorded without counting toward the
strongest baseline only with a written reason (notCountedReason), and a caveat then states
what the bar would be with it. A probe the user decided must count although it measures
part of the disease carries countedReason, and a caveat states what it reaches alone: the
user's decision of 2026-10-08 for brain-tumor's FLAIR-bright pixel share (a model must
clearly beat a crude bright-blob detector).

How each baseline is computed (deterministic, seed 20261007):
  - Train rows of split.csv only. Two learners per feature set: logistic regression
    (standardised features, log1p for heavy-tailed non-negative ones, balanced class
    weights) and a decision tree of depth 3 (at least 20 images per leaf, balanced
    class weights). Categorical fields are one-hot coded with the training vocabulary.
  - Grouped like the split: 5-fold StratifiedGroupKFold over the split.csv clusters of the
    training rows gives out-of-fold scores, which choose the accuracy cut (best accuracy)
    and the Youden J cut. The hold-out chooses nothing.
  - Each learner is refitted on all training rows and scores the hold-out. The set's
    hold-out AUROC is the better of the two learners: that can only raise the bar a model
    must clear, never lower it.
  - AUROC as imaging_metrics.auroc; its 95% interval with the same stratified bootstrap
    as the model's (imaging_metrics.bootstrap_auroc_ci, 2000 resamples, seed 20261007),
    and the cluster bootstrap (cluster_bootstrap_ci) for reference.
The strongest baseline is the counted entry with the highest hold-out AUROC.

Usage:
  python ml/scripts/compute_baselines.py --slug breast-cancer
  python ml/scripts/compute_baselines.py --slug cataract --dry-run     # print, write nothing
"""
from __future__ import annotations

import argparse
import json
import math
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_metrics_summary import NOT_APPLICABLE_REASON, UNSEEN_REASON_PREFIX  # noqa: E402  (the texts the rule accepts)
from imaging_common import (  # noqa: E402
    DataRootError,
    checks_dir,
    data_relative,
    imaging_data_root,
    manifest_csv_path,
    read_split,
    slug_data_dir,
    split_csv_path,
    split_report_path,
)
from imaging_metrics import (  # noqa: E402
    auroc,
    bootstrap_auroc_ci,
    cluster_bootstrap_ci,
    file_sha256,
    manifest_sha256,
    round_probability,
)

SEED = 20261007
CV_FOLDS = 5
TREE_DEPTH = 3
TREE_MIN_LEAF = 20
BASELINES_FILE = "baselines.json"
SCHEMA_VERSION = 4  # 2: recorded 4b probe families, classified manifest fields, notCountedReason; 3: featureVisibility, visibleToModel, saved-image, probe:4b-<file>:unseen, strongestUnseen; 4: the colour set (not applicable on greyscale slugs)
DARK = 10  # grey level at or below which a pixel counts as background (black margin)
WHITE = 245
RING = 0.08  # outer ring width as a share of the shorter side
HP_SIDE = 128  # high-pass map size, as the 4b cataract probe
HP_BOX = 7
HP_DISC = 0.72  # central disc radius as a share of half the side, as the 4b cataract probe
BRIGHT_FACTOR = 1.5  # brain-tumor 4b intensity finding: brighter than 1.5 x the FLAIR median

# The standard sets, in the order the card shows them. check_staged_gate.py requires every
# one of them in baselines.json (computed and counted, or not applicable with the reason).
STANDARD_SETS = (
    ("metadata", "metadata only"),
    ("size-mode", "image size and mode"),
    ("file-size", "file size"),
    ("brightness-contrast", "brightness and contrast"),
    ("sharpness", "sharpness or blur"),
    ("border-framing", "border or framing fraction"),
    ("slice-position", "slice position"),
)

SIZE_MODE = ["width", "height", "aspect", "channels", "sourceWidth", "sourceHeight", "sourceBits", "sourceMode", "upscaled", "fileWidth", "fileHeight", "fileMode", "fileFormat"]
FILE_SIZE = ["savedBytes", "savedBytesPerPixel", "sourceFileBytes"]
BRIGHTNESS = ["greyMean", "greyStd", "greyP05", "greyP25", "greyP50", "greyP75", "greyP95", "foregroundMean", "foregroundStd"]
SHARPNESS = ["laplacianVar", "meanAbsGradient", "highPass128Std", "highPass128DiscStd"]
BORDER = ["darkShare", "ringDarkShare", "ringWhiteShare", "bboxLeft", "bboxTop", "bboxRight", "bboxBottom", "bboxWidth", "bboxHeight", "foregroundCx", "foregroundCy"]
SLICE = ["relZ", "sliceIndex"]
SAVED_IMAGE = ["width", "height", "aspect", "channels", "savedBytes", "savedBytesPerPixel"]
# The colour set (fix:skin-cancer, 2026-10-13, after review:skin-cancer found a colour-statistics baseline above a bar
# computed from grey statistics only): statistics of the processed image's colour channels. Every value is None on a
# greyscale image, so the set is not applicable on a greyscale slug.
COLOUR = ["redMean", "greenMean", "blueMean", "redStd", "greenStd", "blueStd", "saturationMean", "saturationP90", "redBlueRatio", "greenBlueRatio"]
NOT_APPLICABLE_GREY_REASON = "the saved images are greyscale (mode L), so they hold no colour statistics"
CATEGORICAL = {"sourceMode", "fileMode", "fileFormat", "device", "side", "sex", "eye", "cohort", "site", "gtTier", "source", "preCrop", "acquisitionSource"}

# ── what the model can see (the user's decision of 2026-10-08) ──────────
# Seen: the processed image's own geometry and bytes, and every statistic of its pixels
# (pixel_features). Unseen: everything read from manifest.csv about the source file, the
# photographer's framing, the dataset's fields or the processing record (unseen_features).
PIXEL_FEATURE_NAMES = BRIGHTNESS + SHARPNESS + BORDER + COLOUR + ["greenDisc128Std", "foregroundShare", "saturatedShare", "brightShareOfForeground"]
SEEN_FEATURES = frozenset(SAVED_IMAGE + PIXEL_FEATURE_NAMES)
GENERIC_UNSEEN = frozenset(
    ["sourceWidth", "sourceHeight", "sourceBits", "sourceMode", "upscaled", "fileWidth", "fileHeight", "fileMode", "fileFormat", "sourceFileBytes"]
    + SLICE
    + ["windowLow", "windowHigh", "source"]
)
UNSEEN_WHY = (
    "the sidecar receives only the processed image, never the source file, the manifest or the photographer's framing; "
    "recorded as a known data quirk and not counted toward the bar by the user's decision of 2026-10-08"
)


def unseen_features() -> frozenset[str]:
    """Every feature name that comes from manifest.csv rather than from the processed image."""
    extras = {name for fields in METADATA_EXTRAS.values() for name in fields.values()}
    derived = {name for names in DERIVED_NAMES.values() for name in names}
    return GENERIC_UNSEEN | frozenset(extras) | frozenset(derived)


def feature_visibility(name: str) -> bool:
    """True when the model can see the feature (it is of the processed image or its pixels); BaselineError when unclassified."""
    if name in SEEN_FEATURES:
        return True
    if name in unseen_features():
        return False
    raise BaselineError(
        f"feature {name!r} is classified neither as seen by the model (SEEN_FEATURES) nor as unseen (unseen_features) in "
        "ml/scripts/compute_baselines.py; an unclassified feature could count toward the bar or drop out of it unseen"
    )


def unseen_reason(unseen: list[str]) -> str:
    return f"{UNSEEN_REASON_PREFIX}: {', '.join(unseen)} ({UNSEEN_WHY})"


# Families of the recorded Phase 4b probe files, by the family's short name (the text before
# " ("), and whether the model can see what they measure. Generic names first, then per slug;
# a family that is in neither stops the run.
FAMILY_VISIBILITY_GENERIC = {
    # seen: statistics, geometry and bytes of the saved (processed) image
    "savedBytes": True,
    "savedFileBytes": True,
    "savedWidthHeight": True,
    "savedWidthHeightMode": True,
    "savedAll": True,
    "savedSize": True,
    "sharpness": True,
    "overlayWhitePixels": True,
    "savedImageMargins": True,
    # unseen: the source file, the dataset's fields and the processing record
    "fileBytes": False,
    "fileAll": False,
    "fileWidthHeight": False,
    "fileWidthHeightMode": False,
    "fileFormat": False,
    "fileSizeImageSizeMode": False,
    "fileSizeImageSizeFormat": False,
    "allFileProperties": False,
    "sourceFileBytes": False,
    "sourceModeBits": False,
    "sourceWidthHeightAspect": False,
    "sourceSizeAndMode": False,
    "age": False,
    "age and sex": False,
    "sex": False,
    "eye": False,
    "device": False,
    "side": False,
    "magnification": False,
    "qualityScore": False,
    "slicePosition": False,
}
FAMILY_VISIBILITY = {
    "brain-tumor": {
        "brainArea": False,  # manifest.csv brainPixels, computed by the ingest from the volume's brain mask
        "fileBytesAndSlicePosition": False,
        "fileBytesImageSizeAndMode": False,
        "slicePositionAndBrainArea": False,
    },
    "glaucoma": {
        # of the saved crop's pixels
        "cropOutsideFundus": True,
        "discInCrop": True,
        "imageStatistics": True,  # the 28 global statistics of the crop, savedBytes among them
        "imageStatisticsAcquisition": True,
        "imageStatisticsColour": True,
        "imageStatisticsBorder": True,
        "spotMap": True,
        "spotMapOutsideDisc": True,
        # of the source photograph and the authors' framing
        "authorsCropMargins": False,
        "fundusDiameter": False,
        "sourceFileAll": False,
        "sourceFileAndMargins": False,
        "sourceFraming": False,
        "sourceFileMarginsFraming": False,
    },
    # skin-cancer (classified by split:skin-cancer on 2026-10-13, before any hold-out number existed): the families of
    # checks/metadata-probe.json (ingest/skin-cancer.py --probe). Each holds the source JPEG member's bytes or the
    # source geometry (facts of the source file) or the acquisition source (a dataset field); savedBytes and
    # sourceFileBytes are the generic names above.
    "skin-cancer": {
        "fileMetadata": False,
        "geometryAndModeOnly": False,
        "fileSizeOnly": False,
        "provenanceDatasetColumn": False,
    },
    # pneumonia (classified by baselines-all on 2026-10-14; the files are read by PROBE_READERS below).
    # checks/metadata-probe.json: every family holds the DICOM member's bytes, the source geometry, the DICOM or NIH
    # pixel spacing, the NIH original size or the view field (AP or PA), none of which the sidecar receives.
    # checks/pixel-probe.json pooled families: grey statistics of the saved image (seen; the histogram family includes
    # the lungs and counts by the user's decision B, coordinator default of 2026-10-14), and the same with the view
    # field added ("+view", unseen).
    "pneumonia": {
        "fileMetadata": False,
        "geometryAndModeOnly": False,
        "fileSizeOnly": False,
        "viewOnly": False,
        "acquisitionMetadata": False,
        "fileMetadataPlusView": False,
        "border": True,
        "histogram": True,
        "borderAndHistogram": True,
        "border+view": False,
        "histogram+view": False,
        "borderAndHistogram+view": False,
    },
    # bone-fracture (classified by baselines-all on 2026-10-14): the scanner, its pixel spacing, the projection and the
    # laterality are dataset fields (the image shows the projection, the field is not what the model receives); age and
    # sex are the generic "age and sex" family above (recorded, not counted: coordinator default of 2026-10-14).
    "bone-fracture": {
        "device and pixel spacing": False,
        "projection and laterality": False,
    },
    # diabetic-retinopathy (classified by baselines-all on 2026-10-14; the files are read by PROBE_READERS below):
    # the metadata-probe models all hold the source JPEG's bytes, the photograph's size or the fitted disc diameter
    # (unseen); the pixel probe's six statistics are of the saved disc's pixels (seen).
    "diabetic-retinopathy": {
        "treeAll": False,
        "logisticAll": False,
        "treeGeometryAndMode": False,
        "treeFileSizes": False,
        "logisticFileSizes": False,
        "fovColourBrightness": True,
    },
}


def family_short_name(family: str) -> str:
    return family.split(" (", 1)[0].strip()


def family_visibility(slug: str, family: str, file_name: str = "") -> bool:
    """True when the model can see what a recorded 4b probe family measures; BaselineError when unclassified."""
    short = family_short_name(family)
    table = {**FAMILY_VISIBILITY_GENERIC, **FAMILY_VISIBILITY.get(slug, {})}
    if short in table:
        return table[short]
    raise BaselineError(
        f"probe family {family!r} of checks/{file_name or 'the 4b probe file'} is not classified for {slug} as seen or unseen by "
        "the model (FAMILY_VISIBILITY in ml/scripts/compute_baselines.py); an unclassified family could count toward the bar or "
        "drop out of it unseen"
    )

# manifest.csv extra fields every slug's metadata baseline uses (process_pixels and the common
# ingest fields), and the ones no slug uses, with the reason.
GENERIC_EXTRAS_USED = (
    "source_width", "source_height", "source_bits", "source_mode", "upscaled", "fileWidth", "fileHeight", "fileMode",
    "fileFormat", "fileBytes", "relZ", "slice_index", "window", "source",
)
GENERIC_EXTRAS_LEFT_OUT = {
    "phash8": "perceptual hashes of the saved pixels (a content fingerprint for the duplicate checks, not a file fact)",
    "window_rule": "the text of the intensity window rule (the window values themselves are used)",
}

# Manifest extras each slug's metadata baseline uses (never the label, anything derived from
# it, or a row identifier): manifest field -> feature name.
METADATA_EXTRAS = {
    "breast-cancer": {"device": "device", "side": "side", "csvWidth": "csvWidth", "csvHeight": "csvHeight"},
    "cataract": {"age": "age", "sex": "sex", "eye": "eye"},
    "brain-tumor": {"cohort": "cohort", "site": "site", "gtTier": "gtTier", "slice_count": "sliceCount", "brainPixels": "brainPixels", "slice_axis": "sliceAxis"},
    "glaucoma": {"qualityScore": "qualityScore", "discDiameter": "discDiameter", "preCrop": "preCrop"},
    # lung-cancer (classified by 4c-eval:lung-cancer on 2026-10-08 before any hold-out number existed): the
    # microscope magnification (20x or 40x) and the source JPEG's bytes are acquisition and file facts.
    "lung-cancer": {"magnification": "magnification", "sourceFileBytes": "sourceFileBytes"},
    # skin-cancer (classified by split:skin-cancer on 2026-10-13 before any hold-out number existed): the HAM10000
    # acquisition source (metadata column dataset: vidir_molemax, vidir_modern, rosendahl, vienna_dias; vidir_molemax
    # holds 3,928 benign and 26 malignant images) is a provenance fact like a scanner or site, and source_bytes is
    # the original 600x450 JPEG member's size in the Dataverse zip, a source file fact. Both are unseen by the model as
    # fields; the device's look is not: review:skin-cancer (2026-10-13) showed that the colour cast of the processed
    # image names the source (vidir_molemax at one-vs-rest AUROC 0.996), which is why the counted colour set exists.
    "skin-cancer": {"dataset": "acquisitionSource", "source_bytes": "sourceFileBytes"},
    # tuberculosis (classified by split:tuberculosis on 2026-10-13 before any hold-out number existed; the comment
    # corrected by fix:tuberculosis after review:tuberculosis the same day): the authors' list (train or val) is a
    # dataset field the model never sees. It is not label-free: the train list holds 600 TB of 3,600 images (16.7%)
    # and the val list 200 of 1,000 (20.0%), a weak signal, which is why it stays unseen (recorded, not counted).
    # source_bytes is the TBX11K PNG member's size in the zip, a source file fact, also unseen by the model.
    "tuberculosis": {"tbx11k_list": "tbx11kList", "source_bytes": "sourceFileBytes"},
    # pneumonia (classified by baselines-all on 2026-10-14; the pneumonia model was training, no hold-out number of it
    # existed): the view (AP or PA, from the DICOM ViewPosition and the NIH CSV, the same value on every row) is an
    # acquisition field that goes with the label (77% of Lung Opacity images are AP against 18% of Normal ones); the
    # DICOM header fields, the NIH original size and pixel spacing and the DICOM member's bytes are source file facts.
    # The model sees none of them as fields (the pixels show the view, which the pixel baselines carry).
    "pneumonia": {
        "view": "view",
        "view_csv": "viewCsv",
        "ViewPosition": "dicomViewPosition",
        "BitsStored": "dicomBitsStored",
        "Columns": "dicomColumns",
        "Rows": "dicomRows",
        "Modality": "dicomModality",
        "PhotometricInterpretation": "dicomPhotometric",
        "PixelSpacing": "dicomPixelSpacing",
        "nih_original_width": "nihOriginalWidth",
        "nih_original_height": "nihOriginalHeight",
        "nih_pixel_spacing": "nihPixelSpacing",
        "source_bytes": "sourceFileBytes",
    },
    # bone-fracture (classified by baselines-all on 2026-10-14, as ml/datasets/bone-fracture.json manifestExtraFields
    # proposed; no bone-fracture model existed): the scanner and its pixel spacing, the projection, the laterality, and
    # the child's age and sex are dataset fields the model never receives as fields (age also shows in the growth
    # plates, which the pixel baselines carry). Recorded, not counted (coordinator default of 2026-10-14).
    "bone-fracture": {
        "device": "device",
        "pixelSpacing": "pixelSpacing",
        "projection": "projection",
        "laterality": "laterality",
        "age": "age",
        "sex": "sex",
    },
    # diabetic-retinopathy (classified by baselines-all on 2026-10-14; no DR model existed): the DeepDRiD set (A trains,
    # B and C are held out, so it is constant within each side) and its folder name, the source study, the eye, the
    # photograph number within the eye, the graders' quality scores, the side-conflict flag, the source JPEG's bytes,
    # the photograph's background and where the fitted fundus circle sits in it (DERIVED_EXTRAS), the masked overlay,
    # and the pre-crop rule are dataset fields, source file facts or the processing record, none of which the model sees.
    "diabetic-retinopathy": {
        "set": "deepdridSet",
        "officialSet": "officialSet",
        "study": "deepdridStudy",
        "eye": "eye",
        "shot": "shot",
        "overallQuality": "overallQuality",
        "clarity": "clarity",
        "fieldDefinition": "fieldDefinition",
        "artifact": "artifact",
        "sideConflict": "sideConflict",
        "sourceBytes": "sourceFileBytes",
        "background": "photoBackground",
        "outsideDiscPx": "outsideDiscPx",
        "overlayOutsideDisc": "overlayOutsideDisc",
        "discRadius": "discRadius",
        "discSide": "discSide",
        "discFill": "discFill",
        "discFitRms": "discFitRms",
        "preCrop": "preCrop",
    },
}


def _glaucoma_derived(e: dict) -> dict[str, float | None]:
    """Where the authors' fundus box and the crop sit in the source file (review of 2026-10-08):
    the photographer's framing, which no crop of the saved image can change."""
    w, h = e.get("fileWidth"), e.get("fileHeight")
    out: dict[str, float | None] = {k: None for k in (
        "fundusMarginLeft", "fundusMarginTop", "fundusMarginRight", "fundusMarginBottom", "cropOriginX", "cropOriginY", "cropSideShare"
    )}
    if not isinstance(w, (int, float)) or not isinstance(h, (int, float)) or not w or not h:
        return out
    box = e.get("fundusBox")
    if isinstance(box, list) and len(box) == 4 and all(isinstance(v, (int, float)) for v in box):
        x0, y0, x1, y1 = box
        out.update(fundusMarginLeft=x0 / w, fundusMarginTop=y0 / w, fundusMarginRight=(w - x1) / w, fundusMarginBottom=(h - y1) / w)
    origin = e.get("discOrigin")
    if isinstance(origin, list) and len(origin) == 2 and all(isinstance(v, (int, float)) for v in origin):
        out.update(cropOriginX=origin[0] / w, cropOriginY=origin[1] / h)
    if isinstance(e.get("discDiameter"), (int, float)):
        out["cropSideShare"] = e["discDiameter"] / w
    return out


def _dr_derived(e: dict) -> dict[str, float | None]:
    """Where the fitted fundus circle and the square crop around it sit in the source photograph, as shares of its
    width and height (the camera's framing, which the saved disc does not carry)."""
    out: dict[str, float | None] = {k: None for k in ("discCentreX", "discCentreY", "discOriginX", "discOriginY")}
    w, h = e.get("fileWidth"), e.get("fileHeight")
    if not isinstance(w, (int, float)) or not isinstance(h, (int, float)) or not w or not h:
        return out
    for key, (nx, ny) in (("discCentre", ("discCentreX", "discCentreY")), ("discOrigin", ("discOriginX", "discOriginY"))):
        v = e.get(key)
        if isinstance(v, list) and len(v) == 2 and all(isinstance(t, (int, float)) for t in v):
            out[nx], out[ny] = v[0] / w, v[1] / h
    return out


# Features computed from several manifest fields: slug -> (the fields they consume, function).
DERIVED_EXTRAS = {
    "glaucoma": (("fundusBox", "discOrigin", "discDiameter", "fileWidth", "fileHeight"), _glaucoma_derived),
    "diabetic-retinopathy": (("discCentre", "discOrigin", "fileWidth", "fileHeight"), _dr_derived),
}
DERIVED_NAMES = {
    "glaucoma": ["fundusMarginLeft", "fundusMarginTop", "fundusMarginRight", "fundusMarginBottom", "cropOriginX", "cropOriginY", "cropSideShare"],
    "diabetic-retinopathy": ["discCentreX", "discCentreY", "discOriginX", "discOriginY"],
}

# Manifest extras each slug leaves out of every baseline, with the reason.
LEFT_OUT_FIELDS = {
    "breast-cancer": {
        "histology": "the label (biopsy histology)",
        "birads": "a radiologist's malignancy grade, which the label follows",
        "case": "a row identifier",
        "authorsFold5": "the authors' fold number (an identifier)",
        "authorsFold10": "the authors' fold number (an identifier)",
    },
    "cataract": {
        "labelCode": "the label",
        "labelText": "the label",
        "patient": "a row identifier",
        "parquetRow": "a row identifier",
        "ageSexConflict": "a data-quality flag on 6 rows (age and sex disagree between records)",
    },
    "brain-tumor": {
        "maskPixels": "derived from the tumour mask (the label)",
        "tumourPixels": "derived from the tumour mask (the label)",
        "maskFile": "the tumour mask's file name (the label's source)",
    },
    "glaucoma": {
        "patient": "a row identifier",
        "imageIndex": "a row identifier (the image number within the patient)",
    },
    "lung-cancer": {
        "tissueClass": "the label (the class folder: carcinoma type and grade, or nor)",
        "carcinomaType": "derived from the label (aca or scc on carcinoma rows, empty on normal rows)",
        "differentiation": "derived from the label (bd, md or pd on carcinoma rows, empty on normal rows)",
        "patientId": "a row identifier (the patient number, which is the split's group key)",
        "imageId": "a row identifier (the per-class image number; it runs per class, so it would carry the label)",
    },
    "skin-cancer": {
        "dx": "the label (the HAM10000 diagnosis code: mel and bcc are the positive class, nv, bkl, df and vasc the negative class)",
        "dx_type": (
            "the label's confirmation method (histo, follow_up, consensus, confocal): every malignant lesion in HAM10000 is "
            "histopathology-confirmed, so any other value implies benign; it follows the label, like breast-cancer's birads"
        ),
    },
    "tuberculosis": {
        "tbx11k_class": "the label (the TBX11K folder: tb or health; sick rows are external)",
        "tb_type": "derived from the label (active, latent, active+latent or no-json-box on TB rows; none on every healthy row)",
        "tb_boxes": "derived from the label (the number of TB boxes in the COCO JSON; 0 on every healthy row)",
        "source_sha256": "a content fingerprint of the source PNG bytes (for the duplicate report), not a file fact",
    },
    "pneumonia": {
        "rsna_class": "the label (the RSNA adjudicated 'Calculated' class: Lung Opacity or Normal)",
        "readers": (
            "the labelling process (the number of radiologists who read the image in the RSNA adjudication): an image with an "
            "opacity read went to more readers (521 of the 556 images read by five are Lung Opacity), so it follows the label, "
            "like breast-cancer's birads"
        ),
        "kaggle_id": "a row identifier (the Kaggle patientId, which names one image)",
        "nih_image": "a row identifier (the NIH file name; its 8-digit prefix is the NIH Patient ID, the split's group key)",
    },
    "bone-fracture": {
        "aoClassification": "derived from the diagnosis (the study's AO fracture code, empty when no fracture was coded)",
        "initialExam": (
            "follows the diagnosis: a follow-up exam exists because a fracture was diagnosed (767 of the 801 kept follow-up "
            "images show a fracture); the 4b probe reports it outside its baselines (checks/metadata-probe.json "
            "clinicalContextNotOffered, hold-out AUROC 0.7024)"
        ),
        "osteopenia": (
            "follows the diagnosis: a radiologist's tag that follows cast immobilisation after a fracture (499 of the 510 "
            "tagged images show a fracture); the 4b probe reports it outside its baselines (clinicalContextNotOffered, "
            "hold-out AUROC 0.6328)"
        ),
        "study": "a row identifier (patient_study: the study number within the patient, whose patient part is the split's group key)",
    },
    "diabetic-retinopathy": {
        "grade": "the label (the DeepDRiD DR grade 0 to 4; the label is grade 1 or more)",
        "patientGrade": "derived from the label (patient_DR_Level, the highest grade of the patient's eyes; empty in Set-C)",
        "patient": "a row identifier (the DeepDRiD patient number, the split's group key)",
    },
}

# Slug-specific probes, refitted here: (id, name, features, how[, {"counts": False, "notCountedReason": ...}]).
SLUG_PROBES = {
    "cataract": [
        ("probe:green-disc-sharpness", "green-channel disc sharpness (the 4b cataract probe)", ["greenDisc128Std"],
         "the 4b probe's number: standard deviation of the green channel at 128 px minus its 7 x 7 box mean inside the central disc"),
    ],
    "brain-tumor": [
        ("probe:brain-area", "brain area on the slice (the 4b brain-tumor probe)", ["brainPixels", "foregroundShare"],
         "brain cross-section from manifest.csv brainPixels and the non-black share of the saved slice"),
        ("probe:bright-share", "FLAIR-bright pixel share (the 4b intensity finding)", ["saturatedShare", "brightShareOfForeground"],
         f"share of the slice's pixels at 255 and share of its foreground pixels brighter than {BRIGHT_FACTOR} x the slice's foreground "
         "median (the 4b finding used the volume's FLAIR median, which one saved slice does not carry)",
         {"counts": True,
          "countedReason": "user decision 2026-10-08: a model must clearly beat a crude bright-blob detector"}),
    ],
    "breast-cancer": [
        ("probe:scanner", "scanner alone (the 4b breast-cancer metadata probe)", ["device"],
         "the ultrasound scanner recorded for each image (four scanners)"),
    ],
    "skin-cancer": [
        ("probe:acquisition-source", "acquisition source alone (the 4b skin-cancer metadata probe)", ["acquisitionSource"],
         "the HAM10000 metadata's dataset column: which of the four source collections (vidir_molemax, vidir_modern, rosendahl, "
         "vienna_dias) the image came from; vidir_molemax holds 3,928 benign and 26 malignant images, so the source alone ranks "
         "the classes (a provenance field the model never receives, recorded beside the bar; the model does see the device's look: "
         "the colour cast of the processed image names the source, so the counted colour set carries most of this quirk)"),
    ],
    "tuberculosis": [
        ("probe:source-file-size", "source PNG byte size alone (the 4b tuberculosis listing probe, refitted on the binding split)", ["sourceFileBytes"],
         "the TBX11K PNG member's byte size from the zip's central directory (manifest.csv source_bytes), which the ingest's listing probe found "
         "to predict TB vs healthy before any image was read (stratified CV accuracy 0.9087 against a majority rate of 0.8261, AUROC 0.8026); "
         "a fact of the source file the sidecar never receives, so it is recorded beside the bar and not counted"),
    ],
}

# The Phase 4b probe files read as recorded baselines.
PROBE_FILES = ("image-probe.json", "metadata-probe.json")

CAVEATS = {
    "cataract": "A cataract blurs the view of the retina, so the sharpness baselines measure part of the disease itself. The user decided on 2026-10-08 that a cataract model must still clear them, and that the task reads 'a hazy view of the retina consistent with cataract'.",
    "brain-tumor": "On FLAIR a glioma and its oedema are bright, so the brightness and contrast baseline and the FLAIR-bright pixel share measure part of the lesion itself (ml/datasets/brain-tumor.json shortcutBaselines.intensity). The user decided on 2026-10-08 that both count toward the bar: a model must clearly beat a crude bright-blob detector.",
    "pneumonia": "The whole-image grey levels include the lungs, so the brightness and contrast baseline and the 4b pixel probe's histogram family measure part of the opacity itself; they are statistics of the pixels the model receives, so they count toward the bar (only features the model can see count: the user's decision B, coordinator default of 2026-10-14). The view goes with the label (77% of Lung Opacity images are AP against 18% of Normal ones); the view field is recorded, not counted, but the pixels show the view, so the pooled pixel baselines carry part of it. The per-view numbers (within AP and within PA) are in checks/pixel-probe.json withinView and ml/datasets/pneumonia.json shortcutBaselines.",
    "bone-fracture": "Age shows in the growth plates of a child's wrist, so part of the age signal is in the pixels; the age and sex fields themselves are not seen by the model and are recorded, not counted (coordinator default of 2026-10-14). initialExam and osteopenia follow the diagnosis and are left out of every baseline (fieldClassification.leftOut).",
    "diabetic-retinopathy": "Grade 0 photographs are paler and pinker than DR photographs, a step between grade 0 and grade 1 that hardly grows with the grade (ml/datasets/diabetic-retinopathy.json shortcutBaselines.pixelProbe), so the colour baselines may carry a population or acquisition difference rather than lesions; these data cannot separate the two. The model is trained without extra colour normalisation (coordinator default of 2026-10-14), and the counted colour baselines show whether colour alone explains its result.",
}


class BaselineError(RuntimeError):
    pass


# ── features ────────────────────────────────────────────────────────────


def _box_mean(x: np.ndarray, k: int) -> np.ndarray:
    """k x k box mean with edge padding (k odd), the same size as x (as the 4b cataract probe)."""
    p = k // 2
    xp = np.pad(x, p, mode="edge")
    c = np.pad(xp.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    return (c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]) / (k * k)


_YY, _XX = np.mgrid[0:HP_SIDE, 0:HP_SIDE]
DISC = np.hypot(_YY - (HP_SIDE - 1) / 2, _XX - (HP_SIDE - 1) / 2) <= HP_DISC * HP_SIDE / 2


def _high_pass(channel: Image.Image) -> np.ndarray:
    g = np.asarray(channel.resize((HP_SIDE, HP_SIDE), Image.Resampling.BOX), dtype=np.float64)
    return g - _box_mean(g, HP_BOX)


GREY_MODES = ("1", "L", "LA", "I", "I;16", "F")  # Pillow modes without colour channels


def colour_features(im: Image.Image) -> dict[str, float | None]:
    """The COLOUR statistics of one image; every value None on a greyscale image (the set then does not apply).

    Saturation is (max - min) / max over the three channels of each pixel (0 on grey, 1 on a pure hue), as the
    review measured it; the ratios are of the channel means.
    """
    if im.mode in GREY_MODES:
        return {name: None for name in COLOUR}
    rgb = np.asarray(im.convert("RGB"), dtype=np.float64)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx, mn = rgb.max(axis=2), rgb.min(axis=2)
    sat = (mx - mn) / np.maximum(mx, 1.0)
    return {
        "redMean": float(r.mean()),
        "greenMean": float(g.mean()),
        "blueMean": float(b.mean()),
        "redStd": float(r.std()),
        "greenStd": float(g.std()),
        "blueStd": float(b.std()),
        "saturationMean": float(sat.mean()),
        "saturationP90": float(np.percentile(sat, 90)),
        "redBlueRatio": float(r.mean() / max(float(b.mean()), 1.0)),
        "greenBlueRatio": float(g.mean() / max(float(b.mean()), 1.0)),
    }


def pixel_features(path: Path) -> dict[str, float | None]:
    """Label-free numbers from the saved image's pixels (the COLOUR names are None on a greyscale image)."""
    with Image.open(path) as im:
        im.load()
        grey_im = im.convert("L")
        green_im = im.convert("RGB").getchannel("G") if im.mode != "L" else grey_im
        colour = colour_features(im)
    g = np.asarray(grey_im, dtype=np.float64)
    h, w = g.shape
    fg = g > DARK
    fg_vals = g[fg]
    lap = 4 * g[1:-1, 1:-1] - g[:-2, 1:-1] - g[2:, 1:-1] - g[1:-1, :-2] - g[1:-1, 2:]
    ring = max(1, int(round(RING * min(h, w))))
    ring_mask = np.ones_like(fg)
    ring_mask[ring:-ring, ring:-ring] = False
    hp = _high_pass(grey_im)
    fg_median = float(np.median(fg_vals)) if fg_vals.size else 0.0
    out = {
        "greyMean": float(g.mean()),
        "greyStd": float(g.std()),
        **{f"greyP{q:02d}": float(v) for q, v in zip((5, 25, 50, 75, 95), np.percentile(g, [5, 25, 50, 75, 95]))},
        "foregroundMean": float(fg_vals.mean()) if fg_vals.size else 0.0,
        "foregroundStd": float(fg_vals.std()) if fg_vals.size else 0.0,
        "laplacianVar": float(lap.var()) if lap.size else 0.0,
        "meanAbsGradient": float((np.abs(np.diff(g, axis=1)).mean() + np.abs(np.diff(g, axis=0)).mean()) / 2),
        "highPass128Std": float(hp.std()),
        "highPass128DiscStd": float(hp[DISC].std()),
        "greenDisc128Std": float(_high_pass(green_im)[DISC].std()),
        "darkShare": float(1.0 - fg.mean()),
        "ringDarkShare": float((~fg[ring_mask]).mean()),
        "ringWhiteShare": float((g[ring_mask] >= WHITE).mean()),
        "foregroundShare": float(fg.mean()),
        "saturatedShare": float((g >= 255).mean()),
        "brightShareOfForeground": float((fg_vals > BRIGHT_FACTOR * fg_median).mean()) if fg_vals.size else 0.0,
    }
    rows, cols = np.nonzero(fg.any(axis=1))[0], np.nonzero(fg.any(axis=0))[0]
    if rows.size and cols.size:
        ys, xs = np.nonzero(fg)
        out.update(
            bboxTop=rows[0] / h, bboxBottom=(rows[-1] + 1) / h, bboxLeft=cols[0] / w, bboxRight=(cols[-1] + 1) / w,
            bboxHeight=(rows[-1] + 1 - rows[0]) / h, bboxWidth=(cols[-1] + 1 - cols[0]) / w,
            foregroundCy=float(ys.mean() / h), foregroundCx=float(xs.mean() / w),
        )
    else:
        out.update(bboxTop=0.0, bboxBottom=0.0, bboxLeft=0.0, bboxRight=0.0, bboxHeight=0.0, bboxWidth=0.0, foregroundCy=0.5, foregroundCx=0.5)
    return {**{k: float(v) for k, v in out.items()}, **colour}


def manifest_features(slug: str, row: dict) -> dict[str, object]:
    """Label-free fields of one manifest.csv row (read_manifest shape)."""
    e = row.get("extra") or {}
    w, h = int(row["width"]), int(row["height"])
    out: dict[str, object] = {
        "width": float(w),
        "height": float(h),
        "aspect": w / h if h else 0.0,
        "channels": {"L": 1.0, "RGB": 3.0}.get(row.get("mode"), 0.0),
        "savedBytes": float(row["bytes"]),
        "savedBytesPerPixel": float(row["bytes"]) / (w * h) if w and h else 0.0,
        "sourceWidth": e.get("source_width"),
        "sourceHeight": e.get("source_height"),
        "sourceBits": e.get("source_bits"),
        "sourceMode": e.get("source_mode"),
        "upscaled": 1.0 if e.get("upscaled") else 0.0,
        "fileWidth": e.get("fileWidth"),
        "fileHeight": e.get("fileHeight"),
        "fileMode": e.get("fileMode"),
        "fileFormat": e.get("fileFormat"),
        "sourceFileBytes": e.get("fileBytes"),
        "relZ": e.get("relZ"),
        "sliceIndex": e.get("slice_index"),
        "source": e.get("source"),
    }
    window = e.get("window")
    if isinstance(window, list) and len(window) == 2 and all(isinstance(v, (int, float)) for v in window):
        out["windowLow"], out["windowHigh"] = float(window[0]), float(window[1])
    for key, name in METADATA_EXTRAS.get(slug, {}).items():
        value = e.get(key)
        out[name] = value if isinstance(value, (int, float, str)) or value is None else json.dumps(value, sort_keys=True)
    if slug in DERIVED_EXTRAS:
        out.update(DERIVED_EXTRAS[slug][1](e))
    return out


def metadata_columns(slug: str) -> list[str]:
    extras = list(METADATA_EXTRAS.get(slug, {}).values()) + DERIVED_NAMES.get(slug, [])
    return list(dict.fromkeys(SIZE_MODE + FILE_SIZE + SLICE + ["windowLow", "windowHigh", "source"] + extras))


def manifest_set_columns_of(slug: str) -> dict[str, list[str]]:
    """The standard sets that read manifest.csv only (no pixels): set id -> candidate columns."""
    return {"metadata": metadata_columns(slug), "size-mode": SIZE_MODE, "file-size": FILE_SIZE, "slice-position": SLICE}


def classified_fields(slug: str) -> set[str]:
    derived = DERIVED_EXTRAS.get(slug, ((), None))[0]
    return (
        set(GENERIC_EXTRAS_USED)
        | set(GENERIC_EXTRAS_LEFT_OUT)
        | set(METADATA_EXTRAS.get(slug, {}))
        | set(LEFT_OUT_FIELDS.get(slug, {}))
        | set(derived)
    )


def unclassified_fields(slug: str, manifest_rows: list[dict]) -> list[str]:
    """manifest.csv extra fields that are neither used nor left out with a reason for this slug."""
    seen = {k for r in manifest_rows for k in (r.get("extra") or {})}
    return sorted(seen - classified_fields(slug))


def _present(values: list[object]) -> bool:
    return any(v is not None for v in values)


def manifest_set_columns(slug: str, data_root: str | Path | None = None) -> dict[str, list[str]]:
    """Columns of each manifest-only standard set that the training rows really have (what compute() uses).

    check_staged_gate.py calls it to verify a set that baselines.json marks not applicable.
    """
    from imaging_process import read_manifest  # noqa: PLC0415

    root = imaging_data_root(data_root)
    manifest = {r["path"]: r for r in read_manifest(manifest_csv_path(slug, root))}
    train = [manifest_features(slug, manifest[r.path]) for r in read_split(slug, root) if r.split == "train" and r.path in manifest]
    return {sid: [c for c in cols if _present([f.get(c) for f in train])] for sid, cols in manifest_set_columns_of(slug).items()}


# ── design matrices and learners ───────────────────────────────────────


def design(train: list[dict], hold: list[dict], columns: list[str]) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, list[str]]:
    """(train X for the tree, hold-out X for the tree, train X for LR, hold-out X for LR, column names).

    Columns missing in every training row are dropped. Numbers: missing values take the
    training median. Categories: one-hot with the training vocabulary (unknown -> all 0).
    LR columns of non-negative heavy-tailed numbers are log1p transformed, then all are
    standardised with the training mean and standard deviation.
    """
    tr_cols, ho_cols, lr_tr, lr_ho, names = [], [], [], [], []

    def add(name: str, a: np.ndarray, b: np.ndarray, la: np.ndarray, lb: np.ndarray) -> None:
        tr_cols.append(a)
        ho_cols.append(b)
        lr_tr.append(la)
        lr_ho.append(lb)
        names.append(name)

    for c in columns:
        tv = [r.get(c) for r in train]
        if not _present(tv):
            continue
        hv = [r.get(c) for r in hold]
        if c in CATEGORICAL or any(isinstance(v, str) for v in tv if v is not None):
            for cat in sorted({str(v) for v in tv if v is not None}):
                a = np.array([1.0 if v is not None and str(v) == cat else 0.0 for v in tv])
                b = np.array([1.0 if v is not None and str(v) == cat else 0.0 for v in hv])
                add(f"{c}={cat}", a, b, a, b)
            continue
        a = np.array([float(v) if v is not None else np.nan for v in tv])
        b = np.array([float(v) if v is not None else np.nan for v in hv])
        med = float(np.nanmedian(a))
        a, b = np.where(np.isnan(a), med, a), np.where(np.isnan(b), med, b)
        heavy = a.min() >= 0 and np.percentile(a, 99) > 20 * max(float(np.median(a)), 1e-9)
        add(c, a, b, np.log1p(a) if heavy else a, np.log1p(np.maximum(b, 0)) if heavy else b)
    if not names:
        raise BaselineError("no usable column")
    xt, xh = np.column_stack(tr_cols), np.column_stack(ho_cols)
    lt, lh = np.column_stack(lr_tr), np.column_stack(lr_ho)
    mu, sd = lt.mean(axis=0), lt.std(axis=0)
    sd = np.where(sd > 0, sd, 1.0)
    return xt, xh, (lt - mu) / sd, (lh - mu) / sd, names


def _learners():
    from sklearn.linear_model import LogisticRegression  # noqa: PLC0415
    from sklearn.tree import DecisionTreeClassifier  # noqa: PLC0415

    return {
        "logistic regression": lambda: LogisticRegression(C=1.0, max_iter=5000, class_weight="balanced"),
        f"decision tree (depth {TREE_DEPTH})": lambda: DecisionTreeClassifier(
            max_depth=TREE_DEPTH, min_samples_leaf=TREE_MIN_LEAF, class_weight="balanced", random_state=SEED
        ),
    }


def _scores(model, x: np.ndarray) -> np.ndarray:
    if len(model.classes_) < 2:
        return np.zeros(len(x))
    return model.predict_proba(x)[:, list(model.classes_).index(1)]


def _best_accuracy_cut(y: np.ndarray, s: np.ndarray) -> float:
    """The cut (score >= cut is positive) with the best accuracy on these rows; ties take the lowest cut."""
    cuts = np.unique(s)
    best, best_acc = float(cuts[0]), -1.0
    for c in cuts:
        acc = float(((s >= c) == (y == 1)).mean())
        if acc > best_acc:
            best, best_acc = float(c), acc
    if float(((s >= np.inf) == (y == 1)).mean()) > best_acc:  # calling every image negative
        best = math.inf
    return best


def _youden_cut(y: np.ndarray, s: np.ndarray) -> float:
    cuts = np.unique(s)
    pos, neg = s[y == 1], s[y == 0]
    best, best_j = float(cuts[0]), -2.0
    for c in cuts:
        j = float((pos >= c).mean() + (neg < c).mean() - 1)
        if j > best_j:
            best, best_j = float(c), j
    return best


def fit_set(xt, xh, lt, lh, yt, yh, groups_t, clusters_h) -> dict:
    """Both learners on one feature set: grouped CV on train, refit, hold-out scores."""
    from sklearn.model_selection import StratifiedGroupKFold  # noqa: PLC0415

    folds = list(StratifiedGroupKFold(n_splits=CV_FOLDS, shuffle=True, random_state=SEED).split(xt, yt, groups_t))
    results = {}
    for name, make in _learners().items():
        tree = name.startswith("decision tree")
        xtr, xho = (xt, xh) if tree else (lt, lh)
        oof = np.zeros(len(yt))
        for tr_idx, va_idx in folds:
            m = make().fit(xtr[tr_idx], yt[tr_idx])
            oof[va_idx] = _scores(m, xtr[va_idx])
        model = make().fit(xtr, yt)
        hold = np.array([round_probability(p) for p in _scores(model, xho)])
        acc_cut, j_cut = _best_accuracy_cut(yt, oof), _youden_cut(yt, oof)
        pred = hold >= acc_cut
        jpred = hold >= j_cut
        sens = float(jpred[yh == 1].mean()) if (yh == 1).any() else None
        spec = float((~jpred[yh == 0]).mean()) if (yh == 0).any() else None
        cb = cluster_bootstrap_ci(yh.tolist(), hold.tolist(), clusters_h, j_cut) or {}
        results[name] = {
            "trainCvAuroc": _round(auroc(yt.tolist(), oof.tolist())),
            "holdout": {
                "auroc": _round(auroc(yh.tolist(), hold.tolist())),
                "aurocCi95": bootstrap_auroc_ci(yh.tolist(), hold.tolist()),
                "aurocClusterCi95": cb.get("aurocCi95"),
                "accuracy": _round(float((pred == (yh == 1)).mean())),
                "accuracyCut": "best accuracy on the grouped out-of-fold training scores",
                "balancedAccuracy": _round((sens + spec) / 2) if sens is not None and spec is not None else None,
                "sensitivityAtYoudenCut": _round(sens),
                "specificityAtYoudenCut": _round(spec),
            },
        }
    best = max(results, key=lambda k: (results[k]["holdout"]["auroc"] or 0.0, k == "logistic regression"))
    return {"learner": best, "holdout": results[best]["holdout"], "learners": results}


def _round(x: float | None) -> float | None:
    return None if x is None else round(float(x), 4)


# ── recorded Phase 4b probes ────────────────────────────────────────────


def _num(x: object) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(float(x))


def _when(value: object) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        dt = datetime.fromisoformat(value)
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _holdout_scores(node: object) -> list[tuple[float, float | None]]:
    """(AUROC, accuracy) of every whole-hold-out score under one probe family, never of a hold-out subset."""
    out: list[tuple[float, float | None]] = []
    if isinstance(node, dict):
        if _num(node.get("bestHoldoutAuroc")):
            acc = node.get("bestHoldoutAccuracy")
            out.append((float(node["bestHoldoutAuroc"]), float(acc) if _num(acc) else None))
        for key, value in node.items():
            if "ubset" in str(key):  # holdoutSubsets: a part of the hold-out, not the hold-out
                continue
            if key in ("holdout", "trainToHoldout") and isinstance(value, dict) and _num(value.get("auroc")):
                acc = value.get("accuracy")
                out.append((float(value["auroc"]), float(acc) if _num(acc) else None))
            elif isinstance(value, (dict, list)):
                out.extend(_holdout_scores(value))
    elif isinstance(node, list):
        for value in node:
            out.extend(_holdout_scores(value))
    return out


def probe_families(doc: dict) -> dict[str, dict]:
    """Probe family -> {"auroc", "accuracy"}: the best whole-hold-out score of each family in a 4b probe file."""
    fams: dict[str, dict] = {}
    probes = doc.get("probes")
    if isinstance(probes, dict):
        for name, node in probes.items():
            scores = _holdout_scores(node)
            if scores:
                auc, acc = max(scores, key=lambda s: s[0])
                fams[str(name)] = {"auroc": auc, "accuracy": acc}
    hold = doc.get("holdout")
    if isinstance(hold, dict) and isinstance(hold.get("auroc"), dict):  # unfitted one-number probes (cataract image probe)
        for name, auc in hold["auroc"].items():
            if _num(auc):
                fams.setdefault(str(name), {"auroc": float(auc), "accuracy": None})
    s = doc.get("strongestHoldoutBaseline")
    if isinstance(s, dict) and _num(s.get("auroc")):
        name = str(s.get("probe"))
        prev = fams.get(name) or {}
        if not prev or float(s["auroc"]) >= prev["auroc"]:
            fams[name] = {"auroc": float(s["auroc"]), "accuracy": float(s["accuracy"]) if _num(s.get("accuracy")) else prev.get("accuracy")}
    return fams


def probe_binding(doc: dict, split_sha: str, manifest_sha: str, split_made: datetime | None, holdout_images: int) -> tuple[bool, str]:
    """(bound, how): was this 4b probe file measured on exactly this split.csv and manifest.csv?"""
    written = doc.get("checkedAt") or doc.get("createdAt")
    after = split_made is not None and (_when(written) or datetime.min.replace(tzinfo=timezone.utc)) >= split_made
    has_split, has_manifest = "splitSha256" in doc, "manifestSha256" in doc
    if has_split and has_manifest:
        ok = doc["splitSha256"] == split_sha and doc["manifestSha256"] == manifest_sha
        return ok, f"split.csv {str(doc['splitSha256'])[:12]} and manifest.csv {str(doc['manifestSha256'])[:12]} recorded in the file"
    if has_split or has_manifest:
        key, want = ("splitSha256", split_sha) if has_split else ("manifestSha256", manifest_sha)
        ok = doc[key] == want and after
        return ok, f"{key} {str(doc[key])[:12]} recorded in the file, written {written}, after split.csv was made ({split_made})"
    count = doc.get("holdoutImages")
    ok = after and isinstance(count, int) and count == holdout_images
    return ok, f"no hashes in the file: written {written}, after split.csv was made ({split_made}), hold-out size {count} (this split {holdout_images})"


def _probe_doc(doc: dict, families: dict[str, dict], holdout_images: object = None) -> dict:
    """A 4b probe file in the shape probe_families reads, with the binding fields the file records."""
    out = {k: doc[k] for k in ("slug", "checkedAt", "createdAt", "splitSha256", "manifestSha256", "holdoutImages") if k in doc}
    if "holdoutImages" not in out and isinstance(holdout_images, int) and not isinstance(holdout_images, bool):
        out["holdoutImages"] = holdout_images  # the file records its hold-out size elsewhere (holdout.images)
    out["probes"] = families
    return out


def _fitted(node: dict, auroc_key: str = "holdoutAuroc", accuracy_key: str = "holdoutAccuracy") -> dict | None:
    if not isinstance(node, dict) or not _num(node.get(auroc_key)):
        return None
    acc = node.get(accuracy_key)
    return {"holdout": {"auroc": float(node[auroc_key]), "accuracy": float(acc) if _num(acc) else None}}


def _pneumonia_metadata_probe(doc: dict) -> dict:
    """pneumonia checks/metadata-probe.json: the fitted families at the top level (holdoutAuroc). Left out:
    fileSizeWithinView (the AP and PA parts of the hold-out) and singleFeatureHoldoutAuroc (unfitted)."""
    fams = {}
    for name, node in doc.items():
        fitted = _fitted(node)
        if fitted:
            fams[f"{name} ({', '.join(str(f) for f in node.get('features') or [])})"] = fitted
    return _probe_doc(doc, fams)


def _pneumonia_pixel_probe(doc: dict) -> dict:
    """pneumonia checks/pixel-probe.json: the pooled families (border, histogram, both; each also with the view field),
    the better learner's whole-hold-out score. Left out: withinView (the AP and PA parts of the hold-out, refitted
    within each view) and brightSideBand (shares, no score)."""
    pooled = doc.get("pooled") if isinstance(doc.get("pooled"), dict) else {}
    fams = {
        f"{name} ({node.get('what') or ', '.join(node.get('features') or [])})": {k: node[k] for k in ("holdout", "learners") if k in node}
        for name, node in pooled.items()
        if isinstance(node, dict)
    }
    return _probe_doc(doc, fams)


def _dr_metadata_probe(doc: dict) -> dict:
    """diabetic-retinopathy checks/metadata-probe.json: the fitted models (models.*.holdoutAuroc), each a family.
    Left out: featureAurocHoldout (unfitted). The file records no hashes and its hold-out size under holdout.images,
    so it binds by the time it was written and that size (probe_binding)."""
    models = doc.get("models") if isinstance(doc.get("models"), dict) else {}
    fams = {}
    for name, node in models.items():
        fitted = _fitted(node)
        if fitted:
            fams[f"{name} ({', '.join(str(f) for f in node.get('features') or [])})"] = fitted
    return _probe_doc(doc, fams, (doc.get("holdout") or {}).get("images"))


def _dr_pixel_probe(doc: dict) -> dict:
    """diabetic-retinopathy checks/pixel-probe.json: its one fitted family on the whole hold-out (holdout.auroc). Left
    out: holdoutBySet, holdoutByCamera, holdoutGrade0VsGrade1*, fittedWithinCamera (parts of the hold-out) and
    featureAurocHoldout (unfitted). Binds as the metadata probe above."""
    hold = doc.get("holdout") if isinstance(doc.get("holdout"), dict) else {}
    fams = {}
    fitted = _fitted(hold, "auroc", "accuracy")
    if fitted:
        fams[
            "fovColourBrightness (mean red, green, blue and grey, grey standard deviation and field fraction of the saved disc "
            "inside 0.93 R; logistic regression fitted on Set-A)"
        ] = fitted
    return _probe_doc(doc, fams, hold.get("images"))


# Phase 4b probe files written before the shape probe_families reads ("probes", "holdout.auroc",
# "strongestHoldoutBaseline") was agreed: slug -> {file name -> reader}. A reader returns the file in that shape with
# every binding field the file records, so probe_binding still decides whether it was measured on this split, and
# keeps only scores of the whole hold-out: never a part of it (a view, a camera, a set or a grade) and never an
# unfitted single feature, whose direction no training rows chose (each such feature is in a fitted family of the
# same file or in a refitted set here). A file named here that is not in PROBE_FILES is read too.
PROBE_READERS = {
    "pneumonia": {"metadata-probe.json": _pneumonia_metadata_probe, "pixel-probe.json": _pneumonia_pixel_probe},
    "diabetic-retinopathy": {"metadata-probe.json": _dr_metadata_probe, "pixel-probe.json": _dr_pixel_probe},
}


def probe_file_names(slug: str) -> tuple[str, ...]:
    """The 4b probe files read for a slug: PROBE_FILES, then any other file its PROBE_READERS entry names."""
    return PROBE_FILES + tuple(n for n in PROBE_READERS.get(slug, {}) if n not in PROBE_FILES)


def recorded_probes(slug: str, root: Path, split_sha: str, manifest_sha: str, holdout_images: int) -> list[dict]:
    """The Phase 4b probe files as recorded baselines; refuses one measured on other data (BaselineError)."""
    report = {}
    try:
        report = json.loads(split_report_path(slug, root).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        pass
    split_made = _when(report.get("createdAt")) if isinstance(report, dict) else None
    out: list[dict] = []
    readers = PROBE_READERS.get(slug, {})
    for name in probe_file_names(slug):
        path = checks_dir(slug, root) / name
        if not path.exists():
            continue
        try:
            doc = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise BaselineError(f"checks/{name} is not valid JSON ({exc}); re-run the Phase 4b probe for {slug}") from exc
        if not isinstance(doc, dict):
            raise BaselineError(f"checks/{name} is not a JSON object; re-run the Phase 4b probe for {slug}")
        if name in readers:
            doc = readers[name](doc)
        bound, how = probe_binding(doc, split_sha, manifest_sha, split_made, holdout_images)
        if not bound:
            raise BaselineError(
                f"checks/{name} was not measured on this split.csv and manifest.csv ({how}); re-run the Phase 4b probe for "
                f"{slug} first, so that none of its probes drops out of the bar"
            )
        fams = probe_families(doc)
        if not fams:
            raise BaselineError(f"checks/{name} holds no hold-out AUROC this script can read; record its probes or remove the file")
        for fam in fams:
            fams[fam]["visibleToModel"] = family_visibility(slug, fam, name)
        kind = Path(name).stem.replace("-probe", "")
        # The families the model can see count; the others are recorded beside the bar as a data quirk.
        for suffix, seen in (("", True), (":unseen", False)):
            group = {k: fams[k] for k in sorted(fams) if fams[k]["visibleToModel"] is seen}
            if not group:
                continue
            best = max(group, key=lambda k: group[k]["auroc"])
            entry = {
                "id": f"probe:4b-{Path(name).stem}{suffix}",
                "name": f"4b {kind} probe, {best} (recorded{'' if seen else '; features the model never sees'})",
                "status": "recorded",
                "features": list(group),
                "families": group,
                "featureVisibility": {k: seen for k in group},
                "visibleToModel": seen,
                "howComputed": (
                    f"checks/{name} (Phase 4b probe, written {doc.get('checkedAt') or doc.get('createdAt')}): the best whole-hold-out "
                    f"AUROC of each of its {len(group)} probe families that the model {'can' if seen else 'cannot'} see "
                    f"({len(fams)} families in the file), as recorded (not refitted here); bound by {how}"
                ),
                "holdout": {"auroc": group[best]["auroc"], "accuracy": group[best]["accuracy"]},
                "countsTowardStrongest": seen,
            }
            if not seen:
                entry["notCountedReason"] = unseen_reason([family_short_name(k) for k in group])
            out.append(entry)
    return out


# ── the slug ────────────────────────────────────────────────────────────


def _sha(path: Path) -> str:
    return file_sha256(path)


def compute(slug: str, data_root: str | Path | None = None, log=print) -> dict:
    t0 = time.time()
    from imaging_process import read_manifest  # noqa: PLC0415

    root = imaging_data_root(data_root)
    base = slug_data_dir(slug, root)
    split_rows = [r for r in read_split(slug, root) if r.split in ("train", "holdout")]
    manifest = {r["path"]: r for r in read_manifest(manifest_csv_path(slug, root))}
    missing = [r.path for r in split_rows if r.path not in manifest]
    if missing:
        raise BaselineError(f"{len(missing)} split.csv rows are not in manifest.csv (first {missing[0]})")
    unclassified = unclassified_fields(slug, [manifest[r.path] for r in split_rows])
    if unclassified:
        raise BaselineError(
            f"manifest.csv extra fields not classified for {slug}: {', '.join(unclassified)}. Add each to METADATA_EXTRAS (a "
            "non-disease fact the metadata baseline must use, for example where a crop sits in the source photograph) or to "
            "LEFT_OUT_FIELDS with the reason (the label, anything derived from it, or a row identifier) in "
            "ml/scripts/compute_baselines.py; a field left unclassified would drop out of the bar unseen"
        )
    split_sha, manifest_sha = _sha(split_csv_path(slug, root)), _sha(manifest_csv_path(slug, root))
    hold_count = sum(1 for r in split_rows if r.split == "holdout")
    recorded = recorded_probes(slug, root, split_sha, manifest_sha, hold_count)  # refuses a stale 4b probe before any image is read
    feats: dict[str, dict] = {}
    shas: dict[str, str] = {}
    for i, r in enumerate(sorted(split_rows, key=lambda r: r.path)):
        p = base / r.path
        feats[r.path] = {**manifest_features(slug, manifest[r.path]), **pixel_features(p)}
        shas[r.path] = _sha(p)
        if (i + 1) % 1000 == 0:
            log(f"  {slug}: features of {i + 1} of {len(split_rows)} images ({time.time() - t0:.0f} s)")
    train = sorted((r for r in split_rows if r.split == "train"), key=lambda r: r.path)
    hold = sorted((r for r in split_rows if r.split == "holdout"), key=lambda r: r.path)
    yt = np.array([r.label for r in train])
    yh = np.array([r.label for r in hold])
    if len(set(yt.tolist())) < 2 or len(set(yh.tolist())) < 2:
        raise BaselineError("train and hold-out both need both classes")
    ft, fh = [feats[r.path] for r in train], [feats[r.path] for r in hold]
    groups_t = [r.cluster for r in train]
    clusters_h = [r.cluster for r in hold]

    def manifest_hash(rows) -> str:
        return manifest_sha256((data_relative(slug, r.path), shas[r.path], r.label) for r in rows)

    used = list(GENERIC_EXTRAS_USED) + list(METADATA_EXTRAS.get(slug, {})) + list(DERIVED_EXTRAS.get(slug, ((), None))[0])
    left_out = {**GENERIC_EXTRAS_LEFT_OUT, **LEFT_OUT_FIELDS.get(slug, {})}
    left_text = "; ".join(f"{k} ({v})" for k, v in left_out.items())
    msets = manifest_set_columns_of(slug)
    sets: list[tuple] = [
        ("metadata", "metadata only", msets["metadata"],
         "manifest.csv fields that are not the label: " + ", ".join(msets["metadata"]) + f". Left out: {left_text}"),
        ("size-mode", "image size and mode", msets["size-mode"], "saved and source geometry, bit depth and mode from manifest.csv"),
        ("file-size", "file size", msets["file-size"], "saved PNG/JPEG bytes, bytes per pixel, the source file's bytes where recorded"),
        ("brightness-contrast", "brightness and contrast", BRIGHTNESS, f"grey-level statistics of the saved image; foreground = grey level above {DARK}"),
        ("sharpness", "sharpness or blur", SHARPNESS, f"Laplacian variance and mean absolute gradient at full size; standard deviation of the grey image at {HP_SIDE} px minus its {HP_BOX} x {HP_BOX} box mean, whole and inside the central disc (radius {HP_DISC} of half the side)"),
        ("border-framing", "border or framing fraction", BORDER, f"black (grey <= {DARK}) share overall and in the outer {int(RING * 100)}% ring, white (>= {WHITE}) share in that ring, bounding box and centroid of the non-black foreground"),
        ("slice-position", "slice position", msets["slice-position"], "manifest.csv extra.relZ and extra.slice_index"),
        ("saved-image", "saved image facts (size, mode and bytes of the processed image)", SAVED_IMAGE,
         "the processed image's own width, height, aspect, channels, bytes and bytes per pixel: facts of the image the sidecar receives "
         "(its bytes at the pipeline's fixed size and encoder settings measure only the compressibility of its pixels)"),
        ("colour", "colour statistics (channel means and spreads, saturation, channel ratios of the processed image)", COLOUR,
         "mean and standard deviation of the red, green and blue channels, mean and 90th percentile of the pixel saturation "
         "((max - min) / max over the three channels), and the red/blue and green/blue mean ratios of the processed image: the colour "
         "cast and its spread, statistics of the pixels the sidecar receives (on a colour modality they carry the device or the "
         "lighting); not applicable on a greyscale slug"),
    ] + list(SLUG_PROBES.get(slug, []))

    baselines: list[dict] = []
    for spec in sets:
        set_id, name, cols, how = spec[:4]
        counting = spec[4] if len(spec) > 4 else {}
        usable = [c for c in cols if _present([f.get(c) for f in ft])]
        entry: dict = {"id": set_id, "name": name, "features": usable, "howComputed": how}
        if not usable:
            # a manifest-only set with no field for this slug, or the colour set on a greyscale slug (every value None)
            entry.update(status="not-applicable", reason=NOT_APPLICABLE_GREY_REASON if set_id == "colour" else NOT_APPLICABLE_REASON)
            baselines.append(entry)
            continue
        visibility = {c: feature_visibility(c) for c in usable}  # refuses an unclassified feature before any fit
        unseen = [c for c, seen in visibility.items() if not seen]
        xt, xh, lt, lh, names = design(ft, fh, usable)
        entry.update(status="computed", columns=names, featureVisibility=visibility, visibleToModel=not unseen, **fit_set(xt, xh, lt, lh, yt, yh, groups_t, clusters_h))
        entry["countsTowardStrongest"] = bool(counting.get("counts", True)) and not unseen
        if unseen:
            entry["notCountedReason"] = unseen_reason(unseen)
        elif not entry["countsTowardStrongest"]:
            entry["notCountedReason"] = counting["notCountedReason"]
        elif counting.get("countedReason"):
            entry["countedReason"] = counting["countedReason"]
        baselines.append(entry)
        log(f"  {slug}: {name:34} hold-out AUROC {entry['holdout']['auroc']} ({entry['learner']}), accuracy {entry['holdout']['accuracy']}"
            + ("" if entry["countsTowardStrongest"] else (" (recorded, not counted: unseen " + ", ".join(unseen) + ")" if unseen else " (recorded, not counted)")))
    for rec in recorded:
        baselines.append(rec)
        log(f"  {slug}: {rec['name']:34} hold-out AUROC {rec['holdout']['auroc']} (recorded, {len(rec['families'])} families"
            + ("" if rec["countsTowardStrongest"] else ", not counted: the model never sees them") + ")")

    def has_auroc(b: dict) -> bool:
        return isinstance((b.get("holdout") or {}).get("auroc"), (int, float))

    counted = [b for b in baselines if b.get("countsTowardStrongest") and has_auroc(b)]
    strongest = max(counted, key=lambda b: b["holdout"]["auroc"]) if counted else None
    unseen_entries = [b for b in baselines if b.get("visibleToModel") is False and has_auroc(b)]
    strongest_unseen = max(unseen_entries, key=lambda b: b["holdout"]["auroc"]) if unseen_entries else None
    caveats = [CAVEATS[slug]] if slug in CAVEATS else []
    for b in baselines:
        auc = (b.get("holdout") or {}).get("auroc")
        if b.get("countedReason") and isinstance(auc, (int, float)):
            caveats.append(
                f"{b['name']} ({b['id']}) alone reaches hold-out AUROC {auc} on this hold-out and counts toward the bar: {b['countedReason']}."
            )
        if b.get("countsTowardStrongest") is False and b.get("visibleToModel") is not False and isinstance(auc, (int, float)) and strongest is not None:
            bar = strongest["holdout"]["auroc"]
            caveats.append(
                f"{b['name']} ({b['id']}, hold-out AUROC {auc}) is recorded but not counted: {b['notCountedReason']} "
                + (f"Counted, it would raise the bar from {bar} to {auc}." if auc > bar else f"Counted, it would not change the bar ({bar}).")
            )
    if strongest_unseen is not None and strongest is not None and strongest_unseen["holdout"]["auroc"] > strongest["holdout"]["auroc"]:
        caveats.append(
            f"Features the model never sees reach hold-out AUROC {strongest_unseen['holdout']['auroc']} ({strongest_unseen['name']}, "
            f"{strongest_unseen['id']}), above the bar of {strongest['holdout']['auroc']}: a known quirk of the source files, the "
            "photographer's framing or the dataset's fields, recorded and not counted (the user's decision of 2026-10-08: only features "
            "the model can see count toward the bar)."
        )
    seen_used = sorted({c for b in baselines for c, v in (b.get("featureVisibility") or {}).items() if v and b.get("status") == "computed"})
    unseen_used = sorted({c for b in baselines for c, v in (b.get("featureVisibility") or {}).items() if not v and b.get("status") == "computed"})
    majority = max(float((yh == 1).mean()), float((yh == 0).mean()))
    return {
        "schemaVersion": SCHEMA_VERSION,
        "slug": slug,
        "createdAt": datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
        "generator": "ml/scripts/compute_baselines.py",
        "seed": SEED,
        "rule": (
            "The user's decision of 2026-10-08: a model trained on rebuilt data is served only when the lower bound of its "
            "hold-out AUROC 95% interval is above strongest.holdoutAuroc (check_staged_gate.py 'non-disease baselines', "
            "build_metrics_summary.py for promoted rebuilt slugs). Only features the model can see count toward the bar (the user's "
            "decision of 2026-10-08): a baseline that holds a feature of the source file, of the photographer's framing, of the "
            "dataset's fields or of the processing record is computed and recorded as a known data quirk (visibleToModel false, "
            "notCountedReason) and stays out of strongest; the strongest such baseline is strongestUnseen."
        ),
        "method": (
            f"Train rows only; logistic regression (standardised, log1p for heavy-tailed sizes, balanced weights) and a depth-{TREE_DEPTH} "
            f"decision tree (min {TREE_MIN_LEAF} per leaf, balanced weights) per feature set; {CV_FOLDS}-fold StratifiedGroupKFold over the "
            "split.csv clusters of the train rows (seed 20261007) for the out-of-fold scores that choose the accuracy cut and the Youden J "
            "cut; refit on all train rows; scored on the hold-out, which chooses nothing. A set's hold-out AUROC is the better of its two "
            "learners. AUROC 95% interval: imaging_metrics.bootstrap_auroc_ci (stratified, 2000 resamples, seed 20261007), as the "
            "model's; aurocClusterCi95 resamples split.csv clusters. The Phase 4b probe files ("
            + ", ".join(f"checks/{n}" for n in probe_file_names(slug))
            + ") are recorded, each family's best whole-hold-out AUROC, when they were measured on this split."
        ),
        "fieldClassification": {"used": sorted(set(used)), "leftOut": dict(sorted(left_out.items()))},
        "featureVisibility": {
            "rule": (
                "seen: a feature of the processed image the sidecar receives (its geometry, its bytes at the pipeline's fixed size and "
                "encoder settings, every statistic of its pixels); unseen: a fact of the source file, of the photographer's framing, of "
                "the dataset's fields or of the processing record, which the model never receives"
            ),
            "seen": seen_used,
            "unseen": unseen_used,
        },
        "data": {
            "splitFile": f"imaging/{slug}/split.csv",
            "splitSha256": split_sha,
            "manifestSha256": manifest_sha,
            "holdoutManifestSha256": manifest_hash(hold),
            "trainManifestSha256": manifest_hash(train),
            "train": {"images": len(train), "positive": int(yt.sum()), "negative": int(len(yt) - yt.sum()), "clusters": len(set(groups_t))},
            "holdout": {"images": len(hold), "positive": int(yh.sum()), "negative": int(len(yh) - yh.sum()), "clusters": len(set(clusters_h)), "majorityRate": round(majority, 4)},
        },
        "baselines": baselines,
        "strongest": None if strongest is None else {
            "id": strongest["id"],
            "name": strongest["name"],
            "holdoutAuroc": strongest["holdout"]["auroc"],
            "holdoutAurocCi95": strongest["holdout"].get("aurocCi95"),
            "holdoutAccuracy": strongest["holdout"].get("accuracy"),
            "learner": strongest.get("learner"),
        },
        "strongestUnseen": None if strongest_unseen is None else {
            "id": strongest_unseen["id"],
            "name": strongest_unseen["name"],
            "holdoutAuroc": strongest_unseen["holdout"]["auroc"],
            "holdoutAccuracy": strongest_unseen["holdout"].get("accuracy"),
            "learner": strongest_unseen.get("learner"),
            "note": "the strongest baseline built from features the model never sees; recorded, not counted toward the bar",
        },
        "caveats": caveats,
        "seconds": round(time.time() - t0, 1),
    }


def write(slug: str, result: dict, data_root: str | Path | None = None) -> Path:
    out = checks_dir(slug, imaging_data_root(data_root)) / BASELINES_FILE
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_name(out.name + ".tmp")
    tmp.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8", newline="\n")
    tmp.replace(out)
    return out


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Non-disease baselines for one rebuilt slug (checks/baselines.json)")
    ap.add_argument("--slug", required=True)
    ap.add_argument("--data-root", default=None, help="IMAGING_DATA_ROOT (default C:\\SoftWellnessData)")
    ap.add_argument("--dry-run", action="store_true", help="compute and print, write nothing")
    args = ap.parse_args(argv)
    try:
        result = compute(args.slug, args.data_root)
    except (BaselineError, DataRootError) as exc:
        print(f"{args.slug}: {exc}", file=sys.stderr)
        return 1
    s = result["strongest"]
    print(f"{args.slug}: strongest non-disease baseline {s['name'] if s else None}: hold-out AUROC {s['holdoutAuroc'] if s else None} "
          f"(interval {s['holdoutAurocCi95'] if s else None}), accuracy {s['holdoutAccuracy'] if s else None}; "
          f"hold-out majority rate {result['data']['holdout']['majorityRate']}; {result['seconds']} s")
    u = result["strongestUnseen"]
    if u:
        print(f"{args.slug}: strongest baseline from features the model never sees (recorded, not counted) {u['name']}: hold-out AUROC {u['holdoutAuroc']}")
    for c in result["caveats"]:
        print(f"  caveat: {c}")
    if not args.dry_run:
        print(f"wrote {write(args.slug, result, args.data_root)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
