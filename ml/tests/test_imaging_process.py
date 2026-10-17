"""imaging_process: loading (16-bit, modes, DICOM, NIfTI), one processing for both classes, pHash, manifest."""
from __future__ import annotations

import inspect
import io
import json

import imaging_process as ip
import numpy as np
import pytest
from PIL import Image

L_SPEC = ip.ProcessingSpec(channels="L")
RGB_SPEC = ip.ProcessingSpec(channels="RGB")


def png_bytes(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def noise(seed: int, shape=(300, 400), dtype=np.uint8, high=256) -> np.ndarray:
    return np.random.default_rng(seed).integers(0, high, size=shape, dtype=np.int64).astype(dtype)


def decode(processed: ip.Processed) -> np.ndarray:
    with Image.open(io.BytesIO(processed.data)) as im:
        return np.asarray(im)


# ── loading and 16-bit windows ─────────────────────────────────────────


def test_16_bit_png_is_windowed_to_8_bits_by_percentile():
    rng = np.random.default_rng(1)
    arr = (1000 + rng.integers(0, 2000, size=(500, 700))).astype(np.uint16)  # 12-bit-like data in a 16-bit file
    src = ip.load_pixels(png_bytes(Image.fromarray(arr)))
    assert src.mode == "I;16" and src.bits == 16
    out = ip.process_pixels(src, L_SPEC)
    assert (out.width, out.height) == (384, 274)
    assert out.mode == "L" and out.data[:8] == b"\x89PNG\r\n\x1a\n"
    pixels = decode(out)
    lo, hi = np.percentile(arr.astype(np.float32), [0.5, 99.5])
    assert out.extra["window"] == [round(float(lo), 4), round(float(hi), 4)]
    assert out.extra["window_rule"].startswith("percentile") and out.extra["source_bits"] == 16
    assert pixels.min() == 0 and pixels.max() == 255  # the window spreads the data over 8 bits


def test_fixed_window_maps_values_linearly():
    arr = np.tile(np.linspace(0, 4095, 384).astype(np.uint16), (200, 1))
    spec = ip.ProcessingSpec(channels="L", window={"mode": "fixed", "low": 0, "high": 4095})
    out = ip.process_pixels(ip.load_pixels(png_bytes(Image.fromarray(arr))), spec)
    assert (out.width, out.height) == (384, 200)  # already 384 wide: no resampling
    expected = np.rint(arr.astype(np.float64) * 255.0 / 4095.0).astype(np.uint8)
    assert np.array_equal(decode(out), expected)


def test_8_bit_input_keeps_its_values():
    arr = noise(2, shape=(200, 384))
    out = ip.process_pixels(ip.load_pixels(png_bytes(Image.fromarray(arr))), L_SPEC)
    assert np.array_equal(decode(out), arr)
    assert out.extra["window"] == [0.0, 255.0] and out.extra["upscaled"] is False


def test_resize_geometry_and_upscaling_are_recorded():
    assert ip.target_size(600, 450) == (384, 288)
    assert ip.target_size(450, 600) == (288, 384)
    small_src = ip.load_pixels(png_bytes(Image.fromarray(noise(3, shape=(50, 100)))))
    small = ip.process_pixels(small_src, L_SPEC)
    assert (small.width, small.height) == (384, 192) and small.extra["upscaled"] is True
    assert small.extra["source_width"] == 100 and small.extra["source_height"] == 50


# ── modes ──────────────────────────────────────────────────────────────


def test_bilevel_and_two_value_images_are_masks():
    mask = Image.fromarray((noise(4) > 127).astype(np.uint8) * 255).convert("1")
    with pytest.raises(ip.MaskImage):
        ip.load_pixels(png_bytes(mask))
    two = Image.fromarray(((noise(5) > 127) * 4).astype(np.uint8))  # values 0 and 4, mode L
    with pytest.raises(ip.MaskImage):
        ip.process_pixels(ip.load_pixels(png_bytes(two)), L_SPEC)


def test_alpha_is_composited_on_black_and_palette_images_load():
    rgba = np.zeros((40, 60, 4), dtype=np.uint8)
    rgba[..., :3] = 200
    rgba[:, :30, 3] = 255  # left half opaque, right half transparent
    rgba[0, 0, :3] = 10
    src = ip.load_pixels(png_bytes(Image.fromarray(rgba)))  # HxWx4 uint8 is RGBA
    assert src.array.shape == (40, 60, 3)
    assert src.array[5, 10, 0] == 200 and src.array[5, 50, 0] == 0
    pal = Image.fromarray(noise(6, shape=(40, 60))).convert("P")
    out = ip.process_pixels(ip.load_pixels(png_bytes(pal)), RGB_SPEC)
    assert out.mode == "RGB" and out.data[:3] == b"\xff\xd8\xff"


def test_cmyk_jpeg_and_greyscale_conversions():
    cmyk = Image.frombytes("CMYK", (40, 30), np.dstack([noise(i, shape=(30, 40)) for i in range(4)]).tobytes())
    buf = io.BytesIO()
    cmyk.save(buf, format="JPEG", quality=95)
    assert ip.load_pixels(buf.getvalue()).array.shape == (30, 40, 3)
    grey = noise(7, shape=(100, 384))
    as_rgb = Image.fromarray(np.dstack([grey] * 3))  # HxWx3 uint8 is RGB
    out = ip.process_pixels(ip.load_pixels(png_bytes(as_rgb)), L_SPEC)
    assert np.array_equal(decode(out), grey)  # equal channels: the luma is the grey value
    rgb = ip.process_pixels(ip.load_pixels(png_bytes(Image.fromarray(grey))), RGB_SPEC)
    assert decode(rgb).shape == (100, 384, 3)


def test_spec_from_config_enforces_the_storage_rules():
    assert ip.ProcessingSpec.from_config({"channels": "L", "format": "PNG"}).format == "PNG"
    assert ip.ProcessingSpec.from_config({"channels": "RGB", "format": "JPEG"}).extension == ".jpg"
    for bad in (
        {"channels": "L", "format": "JPEG"},
        {"channels": "RGB", "format": "PNG"},
        {"channels": "L", "longestSide": 512},
        {"channels": "L", "resample": "bilinear"},
        {"channels": "RGB", "jpegQuality": 90},
        {"channels": "L", "window": {"mode": "percentile", "low": 50, "high": 10}},
    ):
        with pytest.raises(ValueError):
            ip.ProcessingSpec.from_config(bad)


# ── the same processing for both classes ───────────────────────────────


def test_no_processing_function_takes_a_label():
    for fn in (ip.process_pixels, ip.load_pixels, ip.load_pil, ip.load_dicom, ip.encode, ip.volume_slice):
        assert "label" not in inspect.signature(fn).parameters


def test_identical_images_of_both_classes_are_saved_identically(data_root):
    img = png_bytes(Image.fromarray(noise(8)))
    with ip.ManifestWriter("demo", L_SPEC, source="unit") as w:
        a = w.add_file("neg/a.png", img, source_member="a", group="g1", label=0)
        b = w.add_file("pos/b.png", img, source_member="b", group="g2", label=1)
    assert a["sha256"] == b["sha256"] and a["phash"] == b["phash"]
    keys = ("width", "height", "mode", "bytes")
    assert all(a[k] == b[k] for k in keys)
    for k in ("window", "window_rule", "upscaled", "phash8", "source_bits"):
        assert a["extra"][k] == b["extra"][k]


# ── pHash ──────────────────────────────────────────────────────────────


def smooth_image(seed: int, size=(400, 300)) -> Image.Image:
    """A smooth random field (blurred noise), like an anatomical image at low frequency."""
    small = Image.fromarray(noise(seed, shape=(12, 16)))
    return small.resize(size, Image.Resampling.BICUBIC)


def test_phash_survives_a_rescale_and_separates_different_images():
    a = smooth_image(10)
    h = ip.phash_variants(a)[0]
    h_small = ip.phash_variants(a.resize((250, 188), Image.Resampling.LANCZOS))[0]
    assert ip.hamming(h, h_small) <= 4
    others = [ip.phash_variants(smooth_image(s))[0] for s in range(20, 26)]
    assert min(ip.hamming(h, o) for o in others) > 12


def test_phash_variants_cover_rotations_and_mirror_images():
    a = smooth_image(11)
    variants = ip.phash_variants(a)
    assert len(variants) == 8 and len(set(variants)) > 1
    for k, transform in (
        (1, Image.Transpose.ROTATE_90),
        (2, Image.Transpose.ROTATE_180),
        (3, Image.Transpose.ROTATE_270),
        (4, Image.Transpose.FLIP_LEFT_RIGHT),
    ):
        turned = ip.phash_variants(a.transpose(transform))[0]
        assert ip.hamming(turned, variants[k]) <= 2, ip.DIHEDRAL[k]


def test_near_pairs_finds_pairs_within_the_distance():
    base = np.array([0x0F0F0F0F0F0F0F0F, 0x1234567812345678, 0x0F0F0F0F0F0F0F00], dtype=np.uint64)
    corpus = np.stack([base] * 8, axis=1)
    pairs = {(i, j): d for i, j, d in ip.near_pairs(base, corpus, 6) if i != j}
    assert pairs == {(0, 2): 4, (2, 0): 4}


# ── DICOM and volumes ──────────────────────────────────────────────────


def dicom_bytes(arr: np.ndarray, photometric: str = "MONOCHROME2", **tags) -> bytes:
    from pydicom.dataset import Dataset, FileMetaDataset
    from pydicom.uid import ExplicitVRLittleEndian, SecondaryCaptureImageStorage, generate_uid

    meta = FileMetaDataset()
    meta.MediaStorageSOPClassUID = SecondaryCaptureImageStorage
    meta.MediaStorageSOPInstanceUID = generate_uid()
    meta.TransferSyntaxUID = ExplicitVRLittleEndian
    ds = Dataset()
    ds.file_meta = meta
    ds.SOPClassUID = SecondaryCaptureImageStorage
    ds.SOPInstanceUID = meta.MediaStorageSOPInstanceUID
    ds.Modality = "CR"
    ds.Rows, ds.Columns = arr.shape
    ds.SamplesPerPixel = 1
    ds.PhotometricInterpretation = photometric
    ds.BitsAllocated, ds.BitsStored, ds.HighBit, ds.PixelRepresentation = 16, 12, 11, 0
    for k, v in tags.items():
        setattr(ds, k, v)
    ds.PixelData = arr.astype(np.uint16).tobytes()
    buf = io.BytesIO()
    ds.save_as(buf, enforce_file_format=True)
    return buf.getvalue()


def test_dicom_modality_lut_window_hint_and_technical_tags():
    arr = np.random.default_rng(12).integers(0, 4096, size=(64, 48)).astype(np.uint16)
    data = dicom_bytes(arr, RescaleSlope=2, RescaleIntercept=-100, WindowCenter=2000, WindowWidth=1000, ViewPosition="PA")
    src = ip.load_pixels(data)
    assert src.mode == "DICOM:MONOCHROME2" and src.bits == 12
    assert np.allclose(src.array, arr.astype(np.float32) * 2 - 100)
    assert src.window_hint == (1500.0, 2500.0)
    assert src.info["ViewPosition"] == "PA" and "PatientName" not in src.info
    out = ip.process_pixels(src, ip.ProcessingSpec(channels="L", window={"mode": "dicom"}))
    assert out.extra["window"] == [1500.0, 2500.0]
    assert out.extra["window_rule"].startswith("dicom")


def test_jpeg_baseline_dicom_decodes_without_extra_packages():
    # RSNA 2018 may ship JPEG Baseline DICOMs; pydicom decodes them with Pillow, nothing else installed.
    from pydicom.dataset import Dataset, FileMetaDataset
    from pydicom.encaps import encapsulate
    from pydicom.uid import JPEGBaseline8Bit, SecondaryCaptureImageStorage, generate_uid

    arr = (np.add.outer(np.arange(96), np.arange(128)) % 256).astype(np.uint8)
    jpeg = io.BytesIO()
    Image.fromarray(arr).save(jpeg, format="JPEG", quality=95)
    meta = FileMetaDataset()
    meta.MediaStorageSOPClassUID = SecondaryCaptureImageStorage
    meta.MediaStorageSOPInstanceUID = generate_uid()
    meta.TransferSyntaxUID = JPEGBaseline8Bit
    ds = Dataset()
    ds.file_meta = meta
    ds.SOPClassUID = SecondaryCaptureImageStorage
    ds.SOPInstanceUID = meta.MediaStorageSOPInstanceUID
    ds.Modality = "CR"
    ds.Rows, ds.Columns = arr.shape
    ds.SamplesPerPixel = 1
    ds.PhotometricInterpretation = "MONOCHROME2"
    ds.BitsAllocated, ds.BitsStored, ds.HighBit, ds.PixelRepresentation = 8, 8, 7, 0
    ds.PixelData = encapsulate([jpeg.getvalue()])
    ds["PixelData"].VR = "OB"
    ds["PixelData"].is_undefined_length = True
    buf = io.BytesIO()
    ds.save_as(buf, enforce_file_format=True)
    src = ip.load_pixels(buf.getvalue())
    with Image.open(io.BytesIO(jpeg.getvalue())) as im:
        expected = np.asarray(im, dtype=np.float32)
    assert src.mode == "DICOM:MONOCHROME2" and src.bits == 8
    assert np.array_equal(src.array, expected)
    out = ip.process_pixels(src, L_SPEC)
    assert out.extra["window_rule"].startswith("8-bit") and (out.width, out.height) == (384, 288)


def test_dicom_monochrome1_is_inverted():
    arr = np.random.default_rng(13).integers(0, 4096, size=(32, 32)).astype(np.uint16)
    m1 = ip.load_pixels(dicom_bytes(arr, "MONOCHROME1")).array
    m2 = ip.load_pixels(dicom_bytes(arr, "MONOCHROME2")).array
    assert np.allclose(m1, m2.min() + m2.max() - m2)


def test_nifti_volume_slices_share_one_window(tmp_path):
    import nibabel as nib

    rng = np.random.default_rng(14)
    vol = np.zeros((40, 30, 10), dtype=np.int16)
    vol[5:35, 5:25, :] = rng.integers(100, 3000, size=(30, 20, 10))
    path = tmp_path / "v.nii.gz"
    nib.save(nib.Nifti1Image(vol, np.eye(4)), str(path))
    volume = ip.load_volume(path)
    assert volume.data.shape == (40, 30, 10)
    assert ip.slice_positions(10) == [2, 3, 4, 5, 6, 7]
    assert ip.slice_positions(10, step=3) == [2, 5]
    window = ip.volume_window(volume)
    nz = vol[vol != 0].astype(np.float32)
    assert window == pytest.approx(tuple(np.percentile(nz, [0.5, 99.5])))
    sl = ip.volume_slice(volume, 4)
    assert sl.array.shape == (30, 40)  # rotated 90 degrees
    with pytest.raises(ValueError, match="volume's own window"):
        ip.process_pixels(sl, L_SPEC)
    out = ip.process_pixels(sl, L_SPEC, window=window)
    assert out.extra["window_rule"] == "given (volume window)" and (out.width, out.height) == (384, 288)
    same = ip.load_volume(path.read_bytes())
    assert np.array_equal(same.data, volume.data)


# ── manifest ───────────────────────────────────────────────────────────


def test_manifest_round_trip_resume_and_guards(data_root):
    from imaging_common import manifest_csv_path

    imgs = [png_bytes(Image.fromarray(noise(s))) for s in (20, 21, 22)]
    with ip.ManifestWriter("demo", L_SPEC, source="unit") as w:
        r0 = w.add_file("x/0.tif", imgs[0], source_member="zip:x/0.tif", group="p1", label=0, extra={"view": "PA"})
        w.add_file("x/1.png", imgs[1], source_member="zip:x/1.png", group="p2", label=1)
        assert r0["path"] == "images/x/0.png"  # the saved format decides the extension
        with pytest.raises(ValueError, match="already"):
            w.add_file("x/0.png", imgs[0], source_member="again", group="p1", label=0)
        with pytest.raises(ValueError, match="processing keys"):
            w.add_file("x/9.png", imgs[2], source_member="m", group="p9", label=0, extra={"window": [0, 1]})
        with pytest.raises(ValueError, match="label"):
            w.add_file("x/8.png", imgs[2], source_member="m", group="p8", label=2)
    with pytest.raises(FileExistsError):
        ip.ManifestWriter("demo", L_SPEC)
    with ip.ManifestWriter("demo", L_SPEC, resume=True, source="unit") as w:
        assert w.has("x/0.png") and not w.has("x/2.png")
        w.add_file("x/2.png", imgs[2], source_member="zip:x/2.png", group="p2", label=1)
    rows = ip.read_manifest(manifest_csv_path("demo"))
    assert [r["path"] for r in rows] == ["images/x/0.png", "images/x/1.png", "images/x/2.png"]
    assert rows[0]["extra"]["view"] == "PA" and rows[0]["extra"]["source"] == "unit"
    assert len(rows[0]["extra"]["phash8"]) == 8 and rows[0]["phash"] == rows[0]["extra"]["phash8"][0]
    saved = data_root / "imaging" / "demo" / rows[1]["path"]
    assert saved.stat().st_size == rows[1]["bytes"]
    assert ip.file_sha256_bytes(saved) == rows[1]["sha256"]


def test_manifest_writer_checks_the_disk_before_each_batch(data_root, monkeypatch):
    import fetch_remote

    monkeypatch.setattr(fetch_remote, "free_bytes", lambda path=None: fetch_remote.MIN_FREE_BYTES + 10)
    with ip.ManifestWriter("demo", L_SPEC) as w:
        with pytest.raises(fetch_remote.DiskGuardError):
            w.add_file("a.png", png_bytes(Image.fromarray(noise(30))), source_member="a", group="g", label=0)
    assert not (data_root / "imaging" / "demo" / "images").exists()


def test_source_json_records_processing_and_versions(data_root):
    out = ip.write_source_json("demo", {"kept": {"positive": 1}}, spec=L_SPEC)
    data = json.loads(out.read_text(encoding="utf-8"))
    assert data["processing"]["longestSide"] == 384 and data["processing"]["format"] == "PNG"
    assert data["versions"]["nibabel"] and data["kept"] == {"positive": 1}
