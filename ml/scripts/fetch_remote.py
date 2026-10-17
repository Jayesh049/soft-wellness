#!/usr/bin/env python3
"""Fetch dataset files for the imaging rebuild without keeping whole archives on disk.

Disk is the scarce resource here (drive C: has a few GB free), so the rules are:

  * ensure_free() before every download and every unpack: a step that would leave
    less than MIN_FREE_BYTES (1.5 GiB) free on C: (and on the target drive, when
    that is another one) is refused with DiskGuardError, never forced.
  * RemoteZip reads a remote zip with HTTP Range requests: the end of central
    directory record and the central directory first (ZIP64 included), then only
    the members asked for, adjacent members coalesced into one request of at most
    MAX_SPAN bytes. Nothing is written to disk; every member is checked against its
    CRC-32 and size from the central directory.
  * download_file() is for whole files, and only for files smaller than
    WHOLE_FILE_LIMIT (700 MB). It resumes a partial ".part" file with a Range
    request, retries with backoff, verifies the size (and a checksum when the source
    publishes one), and only then renames the file into place.
  * open_zip() prefers RemoteZip; it falls back to a whole download into the
    temporary folder only when the server ignores Range requests and the archive is
    under WHOLE_FILE_LIMIT. LocalZip.close() deletes that copy.
  * Redirects are followed (figshare, Dataverse and Hugging Face redirect to signed
    S3 or CDN URLs). When a signed URL expires mid-run (HTTP 400/401/403/410 from
    the redirect target), the original URL is resolved again and the read retried.
  * Every request asks for "Accept-Encoding: identity", so byte offsets always refer
    to the file itself and never to a compressed transfer.

Every download and every remote zip session can be logged to a Phase 4 log
(FetchLog): one line with the URL, the bytes fetched, why, and the outcome.

Hugging Face files are fetched per file through their resolve URL (hf_download),
with the size and, for LFS files, the SHA-256 that the Hub publishes, pinned to a
commit (hf_revision). huggingface_hub is imported only by those helpers.

CLI (read-only, nothing is stored):
  python ml/scripts/fetch_remote.py free
  python ml/scripts/fetch_remote.py probe <url>
  python ml/scripts/fetch_remote.py zip-list <url> [--grep TEXT] [--limit N]
"""
from __future__ import annotations

import argparse
import hashlib
import os
import random
import re
import shutil
import struct
import sys
import time
import zipfile
import zlib
from collections.abc import Callable, Iterable, Iterator
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from urllib.parse import quote

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent))
from imaging_common import REPO  # noqa: E402

WHOLE_FILE_LIMIT = 700_000_000  # bytes: a whole-file download must be smaller than 700 MB
MIN_FREE_BYTES = int(1.5 * 1024**3)  # 1.5 GiB must stay free on C: after every step
SYSTEM_DRIVE = Path((os.environ.get("SystemDrive") or "C:") + "\\") if os.name == "nt" else Path("/")
CHUNK = 1 << 20
# Network reads in 64 KiB pieces: urllib3 drops a partly filled piece when a connection
# is cut, so a retry continues from the last whole piece instead of the range start.
STREAM_CHUNK = 64 * 1024
DEFAULT_RETRIES = 6
DEFAULT_BACKOFF = 1.0  # seconds; attempt n waits backoff * 2**n (at most 60 s) plus jitter
TIMEOUT = (20, 120)  # connect, read (seconds)
USER_AGENT = "soft-wellness-imaging-fetch/1 (research dataset download)"
MAX_SPAN = 64 * 1024 * 1024  # most bytes one coalesced range request may cover
MAX_GAP = 1024 * 1024  # adjacent members closer than this share a request
HEADER_SLACK = 512  # local headers can carry a longer extra field than the central directory says
RETRY_STATUS = frozenset({408, 425, 429, 500, 502, 503, 504})
EXPIRED_STATUS = frozenset({400, 401, 403, 410})

EOCD_SIG = b"PK\x05\x06"
ZIP64_LOCATOR_SIG = b"PK\x06\x07"
ZIP64_EOCD_SIG = b"PK\x06\x06"
CENTRAL_SIG = b"PK\x01\x02"
LOCAL_SIG = b"PK\x03\x04"
EOCD_SIZE = 22
ZIP64_LOCATOR_SIZE = 20
ZIP64_EOCD_SIZE = 56
CENTRAL_SIZE = 46
LOCAL_SIZE = 30
MAX_COMMENT = 0xFFFF


class FetchError(RuntimeError):
    """A download or remote read failed after its retries, or its bytes did not verify."""


class RangeNotSupported(FetchError):
    """The server ignores HTTP Range requests (or does not report the file size)."""


class DiskGuardError(RuntimeError):
    """The step would leave less than MIN_FREE_BYTES free; it was not started."""


class _Retryable(Exception):
    pass


class _Expired(_Retryable):
    """The signed redirect target refused the request; the original URL is resolved again."""


# ── log ────────────────────────────────────────────────────────────────


def _now() -> str:
    return datetime.now().isoformat(timespec="seconds")


class FetchLog:
    """Append-only Phase 4 log: one line per command, download or source.

    Lines follow "- <time> | command | <command or URL, with bytes> | <why> | <outcome>"
    and "- <time> | source | <URL or file> | <what it was used for>".
    A FetchLog(None) logs nothing (tests).
    """

    def __init__(self, path: str | Path | None, label: str | None = None):
        self.path = Path(path) if path else None
        if self.path and not self.path.exists():
            self.path.parent.mkdir(parents=True, exist_ok=True)
            self.path.write_text(f"# Phase 4 log: {label or self.path.stem}\n\n", encoding="utf-8")

    @classmethod
    def for_label(cls, label: str) -> FetchLog:
        """The log at .tools/phase4-log/<label with ":" replaced by "-">.md in the repository."""
        return cls(REPO / ".tools" / "phase4-log" / f"{label.replace(':', '-')}.md", label)

    def _append(self, line: str) -> None:
        if not self.path:
            return
        with self.path.open("a", encoding="utf-8", newline="\n") as f:
            f.write(line.replace("\n", " ") + "\n")

    def command(self, command: str, why: str, outcome: str) -> None:
        self._append(f"- {_now()} | command | {command} | {why} | {outcome}")

    def download(self, url: str, nbytes: int | None, why: str, outcome: str) -> None:
        size = f"{nbytes:,} bytes" if isinstance(nbytes, int) else "size unknown"
        self._append(f"- {_now()} | command | GET {url} ({size}) | {why} | {outcome}")

    def source(self, url: str, used_for: str) -> None:
        self._append(f"- {_now()} | source | {url} | {used_for}")


_NO_LOG = FetchLog(None)


# ── disk guard ─────────────────────────────────────────────────────────


def _existing(path: Path) -> Path:
    p = path.resolve()
    while not p.exists() and p != p.parent:
        p = p.parent
    return p


def free_bytes(path: str | Path | None = None) -> int:
    """Free bytes on C: (the system drive), or on the drive of `path` if that has less."""
    places = [SYSTEM_DRIVE]
    if path is not None:
        places.append(_existing(Path(path)))
    return min(shutil.disk_usage(p).free for p in places)


def ensure_free(needed: int, *, step: str, path: str | Path | None = None, reserve: int = MIN_FREE_BYTES) -> int:
    """Refuse (DiskGuardError) a step that would leave less than `reserve` bytes free. Returns the free bytes."""
    free = free_bytes(path)
    after = free - max(0, int(needed))
    if after < reserve:
        raise DiskGuardError(
            f"refused: {step} needs {int(needed):,} bytes; {free:,} bytes are free, which would leave "
            f"{after:,}, below the {reserve:,}-byte reserve (1.5 GiB). Free space first; nothing was started."
        )
    return free


# ── HTTP ───────────────────────────────────────────────────────────────


def make_session(*, trust_env: bool = True) -> requests.Session:
    s = requests.Session()
    s.headers["User-Agent"] = USER_AGENT
    s.headers["Accept-Encoding"] = "identity"
    s.trust_env = trust_env
    return s


def _wait(attempt: int, backoff: float) -> None:
    if backoff > 0:
        time.sleep(min(60.0, backoff * (2**attempt)) + random.uniform(0, backoff))


_CONTENT_RANGE = re.compile(r"bytes\s+(\d+)-(\d+)/(\d+|\*)")


def _parse_content_range(value: str | None) -> tuple[int, int, int | None] | None:
    m = _CONTENT_RANGE.match(value or "")
    if not m:
        return None
    total = None if m.group(3) == "*" else int(m.group(3))
    return int(m.group(1)), int(m.group(2)), total


@dataclass(frozen=True)
class RemoteInfo:
    url: str
    final_url: str
    size: int | None
    ranges: bool
    etag: str | None
    last_modified: str | None


def probe(
    url: str,
    *,
    session: requests.Session | None = None,
    retries: int = DEFAULT_RETRIES,
    backoff: float = DEFAULT_BACKOFF,
) -> RemoteInfo:
    """Size, Range support and redirect target of `url`, from a GET of its first byte.

    A GET with "Range: bytes=0-0" rather than HEAD, because signed S3 URLs are often
    valid for GET only. The body is not read.
    """
    s = session or make_session()
    for attempt in range(retries + 1):
        try:
            with s.get(url, headers={"Range": "bytes=0-0"}, stream=True, timeout=TIMEOUT, allow_redirects=True) as r:
                if r.status_code in RETRY_STATUS:
                    raise _Retryable(f"HTTP {r.status_code}")
                if r.status_code == 206:
                    cr = _parse_content_range(r.headers.get("Content-Range"))
                    size = cr[2] if cr else None
                    return RemoteInfo(url, r.url, size, size is not None, r.headers.get("ETag"), r.headers.get("Last-Modified"))
                if r.status_code == 200:
                    length = r.headers.get("Content-Length")
                    size = int(length) if length and length.isdigit() else None
                    return RemoteInfo(url, r.url, size, False, r.headers.get("ETag"), r.headers.get("Last-Modified"))
                raise FetchError(f"{url}: HTTP {r.status_code} on probe")
        except (requests.RequestException, _Retryable) as exc:
            if attempt >= retries:
                raise FetchError(f"{url}: probe failed after {retries + 1} attempts: {exc}") from exc
            _wait(attempt, backoff)
    raise FetchError(f"{url}: probe failed")  # pragma: no cover - the loop returns or raises


def _hash_file(path: Path, algorithm: str) -> str:
    h = hashlib.new(algorithm)
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(CHUNK), b""):
            h.update(chunk)
    return h.hexdigest()


def download_file(
    url: str,
    dest: str | Path,
    *,
    expected_size: int | None = None,
    checksum: tuple[str, str] | None = None,
    max_bytes: int | None = None,
    session: requests.Session | None = None,
    retries: int = DEFAULT_RETRIES,
    backoff: float = DEFAULT_BACKOFF,
    log: FetchLog | None = None,
    why: str = "",
) -> Path:
    """Download `url` to `dest`, resumable, with retries, size and checksum checks.

    `checksum` is (hashlib algorithm, hex digest), for example ("md5", "...") from
    figshare, Zenodo or Dataverse, or ("sha256", "...") from a Hugging Face LFS file.
    Files of `max_bytes` (700 MB) or more are refused: read them with RemoteZip.
    A partial download is kept as "<dest>.part" and continued on the next call; a
    file that fails its checksum is deleted.
    """
    log = log or _NO_LOG
    s = session or make_session()
    max_bytes = WHOLE_FILE_LIMIT if max_bytes is None else max_bytes
    dest = Path(dest)
    part = dest.with_name(dest.name + ".part")
    info = probe(url, session=s, retries=retries, backoff=backoff)
    if expected_size is not None and info.size is not None and info.size != expected_size:
        raise FetchError(f"{url}: the server reports {info.size:,} bytes, expected {expected_size:,}")
    total = expected_size if expected_size is not None else info.size
    if total is not None and total >= max_bytes:
        raise FetchError(
            f"{url}: {total:,} bytes is not under the {max_bytes:,}-byte whole-download limit; "
            "read the members with RemoteZip instead"
        )
    dest.parent.mkdir(parents=True, exist_ok=True)
    have = part.stat().st_size if part.exists() else 0
    if total is not None and have > total:
        part.unlink()
        have = 0
    ensure_free((total or max_bytes) - have, step=f"download of {url}", path=dest.parent)

    attempt = 0
    while True:
        if total is not None and have >= total:
            break
        resume = have > 0 and info.ranges
        headers = {"Range": f"bytes={have}-"} if resume else {}
        try:
            with s.get(url, headers=headers, stream=True, timeout=TIMEOUT, allow_redirects=True) as r:
                if r.status_code == 416 and total is not None and have == total:
                    break
                if r.status_code in RETRY_STATUS:
                    raise _Retryable(f"HTTP {r.status_code}")
                if r.status_code == 206 and resume:
                    cr = _parse_content_range(r.headers.get("Content-Range"))
                    if not cr or cr[0] != have:
                        raise FetchError(f"{url}: asked for bytes {have}- but got {r.headers.get('Content-Range')}")
                    mode = "ab"
                elif r.status_code == 200:
                    have, mode = 0, "wb"
                else:
                    raise FetchError(f"{url}: HTTP {r.status_code}")
                with part.open(mode) as f:
                    for chunk in r.iter_content(STREAM_CHUNK):
                        f.write(chunk)
                        have += len(chunk)
                        if have > (total if total is not None else max_bytes - 1):
                            raise FetchError(f"{url}: more bytes than expected ({have:,}); stopped")
            if total is None:
                break
            if have < total:
                raise _Retryable(f"connection closed at {have:,} of {total:,} bytes")
        except (requests.RequestException, _Retryable) as exc:
            attempt += 1
            if attempt > retries:
                log.download(url, have, why, f"FAILED after {retries + 1} attempts: {exc}; partial file kept at {part}")
                raise FetchError(f"{url}: download failed after {retries + 1} attempts: {exc}") from exc
            _wait(attempt - 1, backoff)
            have = part.stat().st_size if part.exists() else 0

    size = part.stat().st_size
    if total is not None and size != total:
        raise FetchError(f"{url}: downloaded {size:,} bytes, expected {total:,}")
    if checksum:
        algorithm, digest = checksum
        got = _hash_file(part, algorithm)
        if got.lower() != digest.lower():
            part.unlink()
            log.download(url, size, why, f"FAILED {algorithm} check: got {got}, expected {digest}; file deleted")
            raise FetchError(f"{url}: {algorithm} {got} does not match the published {digest}; the file was deleted")
    part.replace(dest)
    verified = f"{checksum[0]} verified" if checksum else "no published checksum"
    log.download(url, size, why, f"ok, size verified, {verified}, saved to {dest}")
    return dest


# ── zip members ────────────────────────────────────────────────────────


@dataclass(frozen=True)
class ZipMember:
    name: str
    offset: int  # local header offset
    compressed_size: int
    file_size: int
    crc32: int
    method: int  # 0 stored, 8 deflate
    flags: int
    header_hint: int  # local header length if its extra field is as long as the central one

    @property
    def is_dir(self) -> bool:
        return self.name.endswith("/")

    def span_end(self) -> int:
        """Exclusive end of this member's bytes, with slack for a longer local extra field."""
        return self.offset + self.header_hint + HEADER_SLACK + self.compressed_size


def _zip64_values(extra: bytes) -> list[int]:
    """The 8-byte values of the ZIP64 extended-information extra field (header id 0x0001)."""
    i = 0
    while i + 4 <= len(extra):
        hid, size = struct.unpack_from("<HH", extra, i)
        if hid == 0x0001:
            data = extra[i + 4 : i + 4 + size]
            return [struct.unpack_from("<Q", data, k)[0] for k in range(0, len(data) - len(data) % 8, 8)]
        i += 4 + size
    return []


def parse_central_directory(cd: bytes, count: int) -> list[ZipMember]:
    members: list[ZipMember] = []
    p = 0
    for n in range(count):
        if cd[p : p + 4] != CENTRAL_SIG:
            raise FetchError(f"central directory entry {n} has no signature at byte {p}")
        (_, _vm, _vn, flags, method, _t, _d, crc, csize, usize, nlen, xlen, clen, _disk, _ia, _ea, loff) = struct.unpack_from(
            "<4s6H3L5H2L", cd, p
        )
        name_b = cd[p + CENTRAL_SIZE : p + CENTRAL_SIZE + nlen]
        extra = cd[p + CENTRAL_SIZE + nlen : p + CENTRAL_SIZE + nlen + xlen]
        p += CENTRAL_SIZE + nlen + xlen + clen
        if 0xFFFFFFFF in (usize, csize, loff):
            values = _zip64_values(extra)
            i = 0
            try:
                if usize == 0xFFFFFFFF:
                    usize, i = values[i], i + 1
                if csize == 0xFFFFFFFF:
                    csize, i = values[i], i + 1
                if loff == 0xFFFFFFFF:
                    loff, i = values[i], i + 1
            except IndexError as exc:
                raise FetchError(f"central directory entry {n}: ZIP64 sizes are missing from its extra field") from exc
        name = name_b.decode("utf-8") if flags & 0x800 else name_b.decode("cp437")
        members.append(ZipMember(name, loff, csize, usize, crc, method, flags, LOCAL_SIZE + nlen + xlen))
    return members


def _decompress(m: ZipMember, comp: bytes) -> bytes:
    if m.flags & 0x1:
        raise FetchError(f"{m.name}: encrypted members are not supported")
    if m.method == 0:
        out = comp
    elif m.method == 8:
        d = zlib.decompressobj(-15)
        out = d.decompress(comp) + d.flush()
    else:
        raise FetchError(f"{m.name}: compression method {m.method} is not supported (stored and deflate only)")
    if len(out) != m.file_size:
        raise FetchError(f"{m.name}: {len(out):,} bytes after decompression, the central directory says {m.file_size:,}")
    if zlib.crc32(out) & 0xFFFFFFFF != m.crc32:
        raise FetchError(f"{m.name}: CRC-32 mismatch")
    return out


class RemoteZip:
    """A zip on a web server, read with HTTP Range requests; nothing is written to disk.

    members / namelist() / getinfo(name)   the central directory
    read(name)                             one member's bytes, CRC-checked
    iter_read(names=None)                  (member, bytes) for many members, adjacent ones
                                           coalesced into requests of at most MAX_SPAN bytes
    extract_to(name, dest)                 stream one large member to a file

    Raises RangeNotSupported when the server ignores Range or hides the size; use
    open_zip() to fall back to a whole download for archives under 700 MB.
    """

    def __init__(
        self,
        url: str,
        *,
        session: requests.Session | None = None,
        retries: int = DEFAULT_RETRIES,
        backoff: float = DEFAULT_BACKOFF,
        log: FetchLog | None = None,
        why: str = "",
        guard: bool = True,
    ):
        self.url = url
        self.session = session or make_session()
        self.retries = retries
        self.backoff = backoff
        self.log = log or _NO_LOG
        self.why = why
        self.guard = guard
        self.requests = 0
        self.bytes_fetched = 0
        info = probe(url, session=self.session, retries=retries, backoff=backoff)
        if not info.ranges or info.size is None:
            raise RangeNotSupported(f"{url}: the server does not answer Range requests with a size")
        self.size: int = info.size
        self.final_url = info.final_url
        self.members = self._read_central_directory()
        self._by_name = {m.name: m for m in self.members}
        self.log.download(
            url,
            self.bytes_fetched,
            why or "list the archive members",
            f"ok, central directory read with Range requests: {len(self.members):,} entries, archive {self.size:,} bytes",
        )

    # -- transport --

    def _resolve_again(self) -> None:
        info = probe(self.url, session=self.session, retries=self.retries, backoff=self.backoff)
        if info.size != self.size:
            raise FetchError(f"{self.url}: the archive changed size during the read ({self.size:,} -> {info.size})")
        self.final_url = info.final_url

    def _range(self, start: int, end: int) -> bytes:
        """Bytes start..end inclusive; continues a short read and retries failures."""
        if start < 0 or end >= self.size or end < start:
            raise FetchError(f"{self.url}: range {start}-{end} is outside the archive of {self.size:,} bytes")
        want = end - start + 1
        buf = bytearray()
        attempt = 0
        while len(buf) < want:
            at = start + len(buf)
            try:
                with self.session.get(
                    self.final_url,
                    headers={"Range": f"bytes={at}-{end}"},
                    stream=True,
                    timeout=TIMEOUT,
                    allow_redirects=True,
                ) as r:
                    self.requests += 1
                    if r.status_code in EXPIRED_STATUS and self.final_url != self.url:
                        raise _Expired(f"HTTP {r.status_code} from the signed URL; resolving {self.url} again")
                    if r.status_code in RETRY_STATUS:
                        raise _Retryable(f"HTTP {r.status_code}")
                    if r.status_code == 200:
                        raise RangeNotSupported(f"{self.url}: the server ignored a Range request")
                    if r.status_code != 206:
                        raise FetchError(f"{self.url}: HTTP {r.status_code} for bytes {at}-{end}")
                    cr = _parse_content_range(r.headers.get("Content-Range"))
                    if not cr or cr[0] != at:
                        raise FetchError(f"{self.url}: asked for bytes {at}-{end}, got {r.headers.get('Content-Range')}")
                    for chunk in r.iter_content(STREAM_CHUNK):
                        buf += chunk
                        if len(buf) >= want:
                            break
                if len(buf) < want:
                    raise _Retryable(f"short read: {len(buf):,} of {want:,} bytes")
            except (requests.RequestException, _Retryable) as exc:
                attempt += 1
                if attempt > self.retries:
                    raise FetchError(f"{self.url}: bytes {start}-{end} failed after {self.retries + 1} attempts: {exc}") from exc
                _wait(attempt - 1, self.backoff)
                if isinstance(exc, _Expired):
                    self._resolve_again()
        self.bytes_fetched += want
        return bytes(buf[:want])

    # -- central directory --

    def _read_central_directory(self) -> list[ZipMember]:
        tail_len = min(self.size, EOCD_SIZE + MAX_COMMENT + ZIP64_LOCATOR_SIZE)
        tail_start = self.size - tail_len
        tail = self._range(tail_start, self.size - 1)
        pos = tail.rfind(EOCD_SIG)
        while pos >= 0 and pos + EOCD_SIZE > len(tail):
            pos = tail.rfind(EOCD_SIG, 0, pos)
        if pos < 0:
            raise FetchError(f"{self.url}: not a zip archive (no end of central directory record)")
        _, disk, cd_disk, _n_disk, count, cd_size, cd_offset, _clen = struct.unpack_from("<4s4H2LH", tail, pos)
        zip64 = count == 0xFFFF or cd_size == 0xFFFFFFFF or cd_offset == 0xFFFFFFFF
        loc = pos - ZIP64_LOCATOR_SIZE
        if loc >= 0 and tail[loc : loc + 4] == ZIP64_LOCATOR_SIG:
            _, _zdisk, z64_offset, total_disks = struct.unpack_from("<4sLQL", tail, loc)
            if total_disks > 1:
                raise FetchError(f"{self.url}: multi-disk archives are not supported")
            if z64_offset >= tail_start:
                rec = tail[z64_offset - tail_start : z64_offset - tail_start + ZIP64_EOCD_SIZE]
            else:
                rec = self._range(z64_offset, z64_offset + ZIP64_EOCD_SIZE - 1)
            if rec[:4] != ZIP64_EOCD_SIG:
                raise FetchError(f"{self.url}: ZIP64 locator points at no ZIP64 end of central directory record")
            _, _rsize, _vm, _vn, _d, _cdd, _nd, count, cd_size, cd_offset = struct.unpack_from("<4sQ2H2L4Q", rec)
        elif zip64:
            raise FetchError(f"{self.url}: ZIP64 sizes without a ZIP64 locator")
        elif disk != 0 or cd_disk != 0:
            raise FetchError(f"{self.url}: multi-disk archives are not supported")
        if cd_size == 0:
            return []
        if cd_offset + cd_size > self.size:
            raise FetchError(f"{self.url}: the central directory lies outside the archive")
        if cd_offset >= tail_start:
            cd = tail[cd_offset - tail_start : cd_offset - tail_start + cd_size]
        else:
            cd = self._range(cd_offset, cd_offset + cd_size - 1)
        return parse_central_directory(cd, count)

    # -- members --

    def namelist(self) -> list[str]:
        return [m.name for m in self.members]

    def getinfo(self, name: str) -> ZipMember:
        try:
            return self._by_name[name]
        except KeyError:
            raise KeyError(f"{name} is not in {self.url}") from None

    def _data_start(self, m: ZipMember, data: bytes | None, base: int) -> int:
        rel = m.offset - base
        if data is not None and 0 <= rel and rel + LOCAL_SIZE <= len(data):
            header = data[rel : rel + LOCAL_SIZE]
        else:
            header = self._range(m.offset, m.offset + LOCAL_SIZE - 1)
        if header[:4] != LOCAL_SIG:
            raise FetchError(f"{m.name}: no local file header at offset {m.offset}")
        nlen, xlen = struct.unpack_from("<2H", header, 26)
        return m.offset + LOCAL_SIZE + nlen + xlen

    def _extract(self, m: ZipMember, data: bytes, base: int) -> bytes:
        start = self._data_start(m, data, base)
        end = start + m.compressed_size
        if m.compressed_size == 0:
            comp = b""
        elif end - base <= len(data):
            comp = data[start - base : end - base]
        else:
            comp = self._range(start, end - 1)
        return _decompress(m, comp)

    def iter_read(
        self,
        names: Iterable[str] | None = None,
        *,
        max_span: int = MAX_SPAN,
        max_gap: int = MAX_GAP,
    ) -> Iterator[tuple[ZipMember, bytes]]:
        """(member, bytes) for `names` (every file member when None), in archive order."""
        members = [self.getinfo(n) for n in names] if names is not None else [m for m in self.members if not m.is_dir]
        members.sort(key=lambda m: m.offset)
        batch: list[ZipMember] = []
        batch_end = 0
        for m in members:
            if batch and (m.offset - batch_end > max_gap or m.span_end() - batch[0].offset > max_span):
                yield from self._read_batch(batch)
                batch = []
            batch.append(m)
            batch_end = max(batch_end, m.span_end()) if len(batch) > 1 else m.span_end()
        if batch:
            yield from self._read_batch(batch)

    def _read_batch(self, batch: list[ZipMember]) -> Iterator[tuple[ZipMember, bytes]]:
        if self.guard:
            ensure_free(sum(m.file_size for m in batch), step=f"reading {len(batch)} member(s) of {self.url}")
        start = batch[0].offset
        end = min(self.size, max(m.span_end() for m in batch)) - 1
        data = self._range(start, end)
        for m in batch:
            yield m, self._extract(m, data, start)

    def read(self, name: str) -> bytes:
        for _, data in self.iter_read([name]):
            return data
        raise KeyError(name)  # pragma: no cover

    def extract_to(self, name: str, dest: str | Path, *, chunk: int = 16 * 1024 * 1024) -> Path:
        """Stream one member to `dest` without holding it in memory (CRC and size checked)."""
        m = self.getinfo(name)
        if m.method not in (0, 8) or m.flags & 0x1:
            raise FetchError(f"{name}: method {m.method} or encryption is not supported")
        dest = Path(dest)
        ensure_free(m.file_size, step=f"extracting {name} from {self.url}", path=dest.parent)
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_name(dest.name + ".part")
        start = self._data_start(m, None, 0)
        d = zlib.decompressobj(-15) if m.method == 8 else None
        crc, size = 0, 0
        with tmp.open("wb") as f:
            for a in range(start, start + m.compressed_size, chunk):
                b = min(start + m.compressed_size, a + chunk) - 1
                piece = self._range(a, b)
                out = d.decompress(piece) if d else piece
                crc, size = zlib.crc32(out, crc), size + len(out)
                f.write(out)
            if d:
                out = d.flush()
                crc, size = zlib.crc32(out, crc), size + len(out)
                f.write(out)
        if size != m.file_size or (crc & 0xFFFFFFFF) != m.crc32:
            tmp.unlink()
            raise FetchError(f"{name}: extracted {size:,} bytes with a bad size or CRC-32")
        tmp.replace(dest)
        return dest

    def close(self) -> None:
        self.log.download(
            self.url,
            self.bytes_fetched,
            self.why or "read archive members with Range requests",
            f"ok, {self.requests} range request(s) in this session, nothing stored",
        )

    def __enter__(self) -> RemoteZip:
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()


class LocalZip:
    """The same interface as RemoteZip over a local file (the fallback for small archives)."""

    def __init__(self, path: str | Path, *, owned: bool = False, log: FetchLog | None = None):
        self.path = Path(path)
        self.owned = owned
        self.log = log or _NO_LOG
        self.zf = zipfile.ZipFile(self.path)
        self.members = [
            ZipMember(i.filename, i.header_offset, i.compress_size, i.file_size, i.CRC, i.compress_type, i.flag_bits, 0)
            for i in self.zf.infolist()
        ]
        self._by_name = {m.name: m for m in self.members}
        self.size = self.path.stat().st_size

    def namelist(self) -> list[str]:
        return [m.name for m in self.members]

    def getinfo(self, name: str) -> ZipMember:
        return self._by_name[name]

    def read(self, name: str) -> bytes:
        return self.zf.read(name)

    def iter_read(self, names: Iterable[str] | None = None, **_: object) -> Iterator[tuple[ZipMember, bytes]]:
        members = [self.getinfo(n) for n in names] if names is not None else [m for m in self.members if not m.is_dir]
        for m in sorted(members, key=lambda m: m.offset):
            yield m, self.zf.read(m.name)

    def extract_to(self, name: str, dest: str | Path, **_: object) -> Path:
        dest = Path(dest)
        ensure_free(self.getinfo(name).file_size, step=f"extracting {name}", path=dest.parent)
        dest.parent.mkdir(parents=True, exist_ok=True)
        with self.zf.open(name) as src, dest.open("wb") as out:
            shutil.copyfileobj(src, out, CHUNK)
        return dest

    def close(self) -> None:
        self.zf.close()
        if self.owned and self.path.exists():
            self.path.unlink()
            self.log.command(f"delete {self.path}", "temporary whole-archive copy, processed", "deleted")

    def __enter__(self) -> LocalZip:
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()


def open_zip(
    url: str,
    *,
    tmp_dir: str | Path,
    expected_size: int | None = None,
    checksum: tuple[str, str] | None = None,
    session: requests.Session | None = None,
    retries: int = DEFAULT_RETRIES,
    backoff: float = DEFAULT_BACKOFF,
    log: FetchLog | None = None,
    why: str = "",
) -> RemoteZip | LocalZip:
    """RemoteZip when the server answers Range requests; otherwise a whole download under 700 MB."""
    s = session or make_session()
    try:
        return RemoteZip(url, session=s, retries=retries, backoff=backoff, log=log, why=why)
    except RangeNotSupported:
        name = re.sub(r"[^A-Za-z0-9._-]", "_", url.rstrip("/").rsplit("/", 1)[-1]) or "archive"
        dest = Path(tmp_dir) / f"{name}.zip"
        download_file(
            url,
            dest,
            expected_size=expected_size,
            checksum=checksum,
            session=s,
            retries=retries,
            backoff=backoff,
            log=log,
            why=(why + "; " if why else "") + "server ignores Range, whole download under 700 MB",
        )
        return LocalZip(dest, owned=True, log=log)


# ── Hugging Face, one file at a time ───────────────────────────────────

HF_ENDPOINT = "https://huggingface.co"


@dataclass(frozen=True)
class HfFile:
    path: str
    size: int
    sha256: str | None  # published for LFS/Xet files only


def hf_resolve_url(repo_id: str, path: str, revision: str = "main", repo_type: str = "dataset") -> str:
    prefix = {"dataset": "datasets/", "model": "", "space": "spaces/"}[repo_type]
    return f"{HF_ENDPOINT}/{prefix}{repo_id}/resolve/{quote(revision, safe='')}/{quote(path)}"


def hf_revision(repo_id: str, repo_type: str = "dataset") -> str:
    """The current commit of a Hub repository, to pin every file of one ingest to it."""
    from huggingface_hub import HfApi  # noqa: PLC0415

    return HfApi().repo_info(repo_id, repo_type=repo_type).sha


def _hf_entry(item: object) -> HfFile | None:
    size = getattr(item, "size", None)
    if size is None:  # a folder
        return None
    lfs = getattr(item, "lfs", None)
    sha = getattr(lfs, "sha256", None) if lfs is not None else None
    return HfFile(item.path, int(size), sha)


def hf_list(repo_id: str, prefix: str = "", *, revision: str | None = None, repo_type: str = "dataset") -> list[HfFile]:
    """Every file under `prefix` (recursive), with size and LFS SHA-256."""
    from huggingface_hub import HfApi  # noqa: PLC0415

    items = HfApi().list_repo_tree(repo_id, path_in_repo=prefix or None, recursive=True, repo_type=repo_type, revision=revision)
    return sorted((e for e in (_hf_entry(i) for i in items) if e), key=lambda e: e.path)


def hf_file_info(repo_id: str, path: str, *, revision: str | None = None, repo_type: str = "dataset") -> HfFile:
    from huggingface_hub import HfApi  # noqa: PLC0415

    found = [e for e in (_hf_entry(i) for i in HfApi().get_paths_info(repo_id, [path], repo_type=repo_type, revision=revision)) if e]
    if not found:
        raise FetchError(f"{repo_id}: {path} not found at revision {revision or 'main'}")
    return found[0]


def hf_download(
    repo_id: str,
    path: str,
    dest: str | Path,
    *,
    revision: str,
    repo_type: str = "dataset",
    session: requests.Session | None = None,
    log: FetchLog | None = None,
    why: str = "",
    info: HfFile | None = None,
) -> Path:
    """One Hub file through download_file(): resumable, size-checked, SHA-256-checked for LFS files.

    Never goes through the huggingface_hub cache, so nothing stays behind in the
    user profile; delete `dest` once it is processed.
    """
    entry = info or hf_file_info(repo_id, path, revision=revision, repo_type=repo_type)
    return download_file(
        hf_resolve_url(repo_id, path, revision, repo_type),
        dest,
        expected_size=entry.size,
        checksum=("sha256", entry.sha256) if entry.sha256 else None,
        session=session,
        log=log,
        why=why or f"{repo_id}@{revision[:12]}:{path}",
    )


def hf_remote_zip(repo_id: str, path: str, *, revision: str, repo_type: str = "dataset", **kwargs: object) -> RemoteZip:
    """A zip stored on the Hub, read with Range requests like any other RemoteZip."""
    return RemoteZip(hf_resolve_url(repo_id, path, revision, repo_type), **kwargs)  # type: ignore[arg-type]


# ── CLI ────────────────────────────────────────────────────────────────


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n", 1)[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("free", help="free space on C: and the reserve")
    p = sub.add_parser("probe", help="size and Range support of a URL (reads one byte)")
    p.add_argument("url")
    z = sub.add_parser("zip-list", help="list a remote zip's members with Range requests")
    z.add_argument("url")
    z.add_argument("--grep", default="")
    z.add_argument("--limit", type=int, default=50)
    ap.add_argument("--log-label", default="", help="append the fetch to .tools/phase4-log/<label>.md")
    args = ap.parse_args(argv)
    log = FetchLog.for_label(args.log_label) if args.log_label else None

    if args.cmd == "free":
        free = free_bytes()
        print(f"free on {SYSTEM_DRIVE}: {free:,} bytes ({free / 1e9:.2f} GB); reserve {MIN_FREE_BYTES:,} bytes")
        return 0
    if args.cmd == "probe":
        info = probe(args.url)
        print(f"size={info.size} ranges={info.ranges} final={info.final_url[:120]}")
        return 0
    with RemoteZip(args.url, log=log, why="list members (zip-list)") as rz:
        shown = 0
        files = [m for m in rz.members if not m.is_dir]
        print(f"{len(files):,} files, archive {rz.size:,} bytes")
        for m in files:
            if args.grep and args.grep not in m.name:
                continue
            print(f"{m.file_size:>12,}  {m.name}")
            shown += 1
            if shown >= args.limit:
                break
    return 0


if __name__ == "__main__":
    sys.exit(main())
