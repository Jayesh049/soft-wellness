"""fetch_remote: Range reads of zip members (ZIP64, redirects, expiry, retries), resumable downloads, disk guard.

Everything runs against a local http.server (conftest.FileServer); no network.
"""
from __future__ import annotations

import hashlib
import io
import zipfile

import fetch_remote as fr
import pytest

FAST = {"backoff": 0.0}


def build_zip(members: dict[str, bytes]) -> bytes:
    """A zip with alternating stored and deflated members and one directory entry."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr(zipfile.ZipInfo("folder/", date_time=(2020, 1, 1, 0, 0, 0)), b"")
        for i, (name, data) in enumerate(members.items()):
            info = zipfile.ZipInfo(name, date_time=(2020, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED if i % 2 else zipfile.ZIP_STORED
            zf.writestr(info, data)
    return buf.getvalue()


def sample_members(n: int = 24) -> dict[str, bytes]:
    out = {}
    for i in range(n):
        body = hashlib.sha256(str(i).encode()).digest() * (40 + i * 7)
        out[f"folder/img_{i:03d}.png" if i % 3 else f"folder/näme {i}.png"] = body
    return out


def same_as_zipfile(blob: bytes, rz) -> None:
    with zipfile.ZipFile(io.BytesIO(blob)) as zf:
        assert rz.namelist() == zf.namelist()
        for name in zf.namelist():
            if not name.endswith("/"):
                assert rz.read(name) == zf.read(name)


@pytest.fixture(autouse=True)
def _disk(plenty_of_disk):
    pass


def test_remote_zip_lists_and_reads_every_member(file_server):
    members = sample_members()
    blob = build_zip(members)
    file_server.files["a.zip"] = blob
    rz = fr.RemoteZip(file_server.url("files", "a.zip"), **FAST)
    assert rz.size == len(blob)
    same_as_zipfile(blob, rz)
    got = dict((m.name, data) for m, data in rz.iter_read())
    assert got == members
    assert "folder/" not in got  # directories are not yielded


def test_adjacent_members_share_one_request(file_server):
    members = sample_members(40)
    blob = build_zip(members)
    file_server.files["a.zip"] = blob
    rz = fr.RemoteZip(file_server.url("files", "a.zip"), **FAST)
    before = rz.requests
    assert len(list(rz.iter_read())) == 40
    assert rz.requests - before == 1  # one coalesced span for 40 members
    file_server.log.clear()
    picked = [n for n in members][5:7]
    assert [m.name for m, _ in rz.iter_read(picked)] == picked
    assert len(file_server.data_requests("a.zip")) == 1


def test_small_max_span_splits_requests_and_still_reads_everything(file_server):
    members = sample_members(12)
    file_server.files["a.zip"] = build_zip(members)
    rz = fr.RemoteZip(file_server.url("files", "a.zip"), **FAST)
    before = rz.requests
    got = {m.name: d for m, d in rz.iter_read(max_span=3000, max_gap=0)}
    assert got == members
    assert rz.requests - before > 1


def test_zip64_records_and_extra_fields_are_parsed(file_server, monkeypatch):
    # Lower zipfile's ZIP64 thresholds while writing, so the archive carries a ZIP64 end
    # record, a ZIP64 locator, ZIP64 extra fields in the central directory and ZIP64 local headers.
    members = sample_members(10)
    with monkeypatch.context() as m:
        m.setattr(zipfile, "ZIP64_LIMIT", 64)
        blob = build_zip(members)
    assert b"PK\x06\x06" in blob and b"PK\x06\x07" in blob
    file_server.files["z64.zip"] = blob
    rz = fr.RemoteZip(file_server.url("files", "z64.zip"), **FAST)
    same_as_zipfile(blob, rz)
    assert any(m.offset > 64 for m in rz.members)


def test_redirect_is_followed_and_an_expired_signature_is_resolved_again(file_server):
    members = sample_members(6)
    file_server.files["s.zip"] = build_zip(members)
    rz = fr.RemoteZip(file_server.url("redirect", "s.zip"), **FAST)
    assert "/signed/s.zip?sig=1" in rz.final_url
    file_server.valid_sig = 2  # the first signed URL has now expired
    name = next(iter(members))
    assert rz.read(name) == members[name]
    assert "sig=2" in rz.final_url
    statuses = [p for p, _ in file_server.log if p.startswith("/redirect/")]
    assert len(statuses) == 2  # resolved once at open, once after the 403


def test_503_is_retried(file_server):
    members = sample_members(4)
    file_server.files["b.zip"] = build_zip(members)
    file_server.busy = 2
    rz = fr.RemoteZip(file_server.url("busy", "b.zip"), **FAST)
    assert dict((m.name, d) for m, d in rz.iter_read()) == members


def test_connection_cut_mid_body_is_continued_from_where_it_stopped(file_server):
    import numpy as np

    # Incompressible members, about 600 KB, so one span holds several 64 KiB pieces.
    members = {f"m{i:02d}.bin": np.random.default_rng(i).bytes(20_000) for i in range(30)}
    blob = build_zip(members)
    file_server.files["f.zip"] = blob
    rz = fr.RemoteZip(file_server.url("files", "f.zip"), **FAST)
    file_server.cuts = 1
    rz.url = rz.final_url = file_server.url("flaky", "f.zip")
    got = {m.name: d for m, d in rz.iter_read()}
    assert got == members
    ranges = [r for p, r in file_server.data_requests("f.zip") if p.startswith("/flaky/")]
    # The cut span was continued from the last whole piece received, not from its start.
    first, second = (int(r.split("=")[1].split("-")[0]) for r in ranges[:2])
    assert second > first and (second - first) % fr.STREAM_CHUNK == 0


def test_a_corrupt_member_fails_its_crc_check(file_server):
    members = {"x.bin": b"A" * 4000}
    info = zipfile.ZipInfo("x.bin", date_time=(2020, 1, 1, 0, 0, 0))
    info.compress_type = zipfile.ZIP_STORED
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr(info, members["x.bin"])
    blob = bytearray(buf.getvalue())
    blob[100] ^= 0xFF  # inside the stored data
    file_server.files["c.zip"] = bytes(blob)
    rz = fr.RemoteZip(file_server.url("files", "c.zip"), **FAST)
    with pytest.raises(fr.FetchError, match="CRC"):
        rz.read("x.bin")


def test_extract_to_streams_a_member_to_disk(file_server, tmp_path):
    members = sample_members(3)
    file_server.files["e.zip"] = build_zip(members)
    rz = fr.RemoteZip(file_server.url("files", "e.zip"), **FAST)
    name = list(members)[1]  # deflated
    out = rz.extract_to(name, tmp_path / "out.bin", chunk=500)
    assert out.read_bytes() == members[name]


def test_server_without_ranges_falls_back_to_a_whole_download_that_is_deleted(file_server, tmp_path):
    members = sample_members(5)
    blob = build_zip(members)
    file_server.files["n.zip"] = blob
    with pytest.raises(fr.RangeNotSupported):
        fr.RemoteZip(file_server.url("noranges", "n.zip"), **FAST)
    z = fr.open_zip(file_server.url("noranges", "n.zip"), tmp_dir=tmp_path, **FAST)
    assert isinstance(z, fr.LocalZip)
    same_as_zipfile(blob, z)
    copy = z.path
    assert copy.exists() and copy.parent == tmp_path
    z.close()
    assert not copy.exists()


def test_server_without_ranges_is_refused_at_or_above_the_whole_file_limit(file_server, tmp_path, monkeypatch):
    blob = build_zip(sample_members(5))
    file_server.files["n.zip"] = blob
    monkeypatch.setattr(fr, "WHOLE_FILE_LIMIT", len(blob))
    with pytest.raises(fr.FetchError, match="whole-download limit"):
        fr.open_zip(file_server.url("noranges", "n.zip"), tmp_dir=tmp_path, **FAST)
    assert list(tmp_path.iterdir()) == []


def test_download_resumes_a_partial_file(file_server, tmp_path):
    data = bytes(range(256)) * 40
    file_server.files["d.bin"] = data
    dest = tmp_path / "d.bin"
    (tmp_path / "d.bin.part").write_bytes(data[:1000])
    fr.download_file(file_server.url("files", "d.bin"), dest, expected_size=len(data), **FAST)
    assert dest.read_bytes() == data
    assert ("/files/d.bin", "bytes=1000-") in file_server.log
    assert not (tmp_path / "d.bin.part").exists()


def test_download_retries_a_cut_connection_and_verifies_the_checksum(file_server, tmp_path):
    data = b"0123456789" * 500
    file_server.files["d.bin"] = data
    file_server.cuts = 1
    digest = hashlib.md5(data).hexdigest()  # noqa: S324 - the checksum a source publishes
    out = fr.download_file(file_server.url("flaky", "d.bin"), tmp_path / "d.bin", checksum=("md5", digest), **FAST)
    assert out.read_bytes() == data


def test_a_checksum_mismatch_deletes_the_file(file_server, tmp_path):
    file_server.files["d.bin"] = b"abc" * 100
    with pytest.raises(fr.FetchError, match="does not match"):
        fr.download_file(file_server.url("files", "d.bin"), tmp_path / "d.bin", checksum=("sha256", "0" * 64), **FAST)
    assert list(tmp_path.iterdir()) == []


def test_a_size_mismatch_is_refused_before_downloading(file_server, tmp_path):
    file_server.files["d.bin"] = b"abc" * 100
    with pytest.raises(fr.FetchError, match="expected"):
        fr.download_file(file_server.url("files", "d.bin"), tmp_path / "d.bin", expected_size=5, **FAST)
    assert file_server.data_requests("d.bin") == []


def test_whole_downloads_of_700_mb_or_more_are_refused(file_server, tmp_path):
    file_server.files["d.bin"] = b"abc" * 100
    with pytest.raises(fr.FetchError, match="whole-download limit"):
        fr.download_file(file_server.url("files", "d.bin"), tmp_path / "d.bin", max_bytes=300, **FAST)


def test_disk_guard_refuses_a_download_before_any_byte_is_fetched(file_server, tmp_path, monkeypatch):
    file_server.files["d.bin"] = b"x" * 5000
    monkeypatch.setattr(fr, "free_bytes", lambda path=None: fr.MIN_FREE_BYTES + 100)
    with pytest.raises(fr.DiskGuardError, match="refused"):
        fr.download_file(file_server.url("files", "d.bin"), tmp_path / "d.bin", **FAST)
    assert file_server.data_requests("d.bin") == []
    assert list(tmp_path.iterdir()) == []


def test_disk_guard_refuses_a_range_batch_before_reading_it(file_server, monkeypatch):
    members = sample_members(4)
    file_server.files["g.zip"] = build_zip(members)
    rz = fr.RemoteZip(file_server.url("files", "g.zip"), **FAST)
    before = rz.requests
    monkeypatch.setattr(fr, "free_bytes", lambda path=None: fr.MIN_FREE_BYTES + 10)
    with pytest.raises(fr.DiskGuardError):
        list(rz.iter_read())
    assert rz.requests == before


def test_ensure_free_leaves_the_reserve(monkeypatch):
    monkeypatch.setattr(fr, "free_bytes", lambda path=None: fr.MIN_FREE_BYTES + 1000)
    assert fr.ensure_free(1000, step="exactly the reserve") == fr.MIN_FREE_BYTES + 1000
    with pytest.raises(fr.DiskGuardError):
        fr.ensure_free(1001, step="one byte too many")
    assert fr.MIN_FREE_BYTES == int(1.5 * 1024**3)


def test_fetch_log_lines(tmp_path, file_server):
    log = fr.FetchLog(tmp_path / "x.md", "x")
    file_server.files["d.bin"] = b"abc" * 10
    fr.download_file(file_server.url("files", "d.bin"), tmp_path / "d.bin", log=log, why="test", **FAST)
    log.source("https://example.org/page", "label definition")
    lines = (tmp_path / "x.md").read_text(encoding="utf-8").splitlines()
    assert lines[0] == "# Phase 4 log: x"
    assert " | command | GET http://127.0.0.1:" in lines[-2] and "(30 bytes) | test | ok" in lines[-2]
    assert lines[-1].endswith("| source | https://example.org/page | label definition")


def test_hf_resolve_url_is_pinned_to_the_revision():
    url = fr.hf_resolve_url("MedOtter/BraTS-TCGA", "dataset/lgg/TCGA-CS-4942/x flair.nii.gz", revision="abc123")
    assert url == "https://huggingface.co/datasets/MedOtter/BraTS-TCGA/resolve/abc123/dataset/lgg/TCGA-CS-4942/x%20flair.nii.gz"
