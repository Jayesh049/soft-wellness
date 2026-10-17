"""Shared helpers for the imaging pipeline tests: tiny images in temporary folders,
and a local HTTP server for the fetch tests (no network)."""
from __future__ import annotations

import re
import socket
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import numpy as np
import pytest
from PIL import Image


def noise_image(path: Path, seed: int, size: tuple[int, int] = (32, 32)) -> Path:
    """A PNG of random pixels; different seeds give images no hash confuses."""
    rng = np.random.default_rng(seed)
    arr = rng.integers(0, 256, size=(size[1], size[0], 3), dtype=np.uint8)
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(arr).save(path, format="PNG")
    return path


def solid_image(path: Path, size: tuple[int, int] = (32, 32), value: int = 128) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", size, (value, value, value)).save(path, format="PNG")
    return path


@pytest.fixture(autouse=True)
def never_write_the_tracked_hold_out(tmp_path_factory, monkeypatch):
    """No test may write to the real data/imaging-test.

    Once a slug is promoted ("dataLayout": "split" in the real config), the split-layout
    evaluation and duplicate check write its tracked files there by default. Every test
    gets a temporary stand-in instead; a test that needs that folder patches it itself.
    """
    stand_in = tmp_path_factory.mktemp("tracked-imaging-test")
    for name in ("imaging_common", "eval_imaging", "check_duplicate_leakage"):
        module = __import__(name)
        monkeypatch.setattr(module, "TRACKED_TEST_ROOT", stand_in)


@pytest.fixture
def make_noise_tree():
    """Build <root>/<slug>/{positive,negative} with `per_class` distinct noise images each."""

    def build(root: Path, slug: str, per_class: int, seed_base: int) -> list[Path]:
        paths: list[Path] = []
        for c, cls in enumerate(("negative", "positive")):
            for i in range(per_class):
                paths.append(noise_image(root / slug / cls / f"{cls}_{i:03d}.png", seed_base + c * 1000 + i))
        return paths

    return build


# ── local HTTP server ───────────────────────────────────────────────────


class _QuietServer(ThreadingHTTPServer):
    def handle_error(self, request, client_address):  # a client that hangs up early is expected here
        pass


class FileServer:
    """Serves byte strings from `files` on 127.0.0.1 with these URL prefixes:

      /files/<name>     Range supported (206 with Content-Range)
      /noranges/<name>  ignores Range (200, whole body)
      /redirect/<name>  302 to /signed/<name>?sig=<n>, n counting up per redirect
      /signed/<name>    403 unless sig >= valid_sig (an expired signed URL), else like /files
      /busy/<name>      503 for the first `busy` requests, then like /files
      /flaky/<name>     sends half of the first `cuts` bodies over 10 bytes, then drops the connection

    Every request is recorded in `log` as (path, Range header).
    """

    def __init__(self):
        self.files: dict[str, bytes] = {}
        self.log: list[tuple[str, str | None]] = []
        self.sig = 0
        self.valid_sig = 0
        self.busy = 0
        self.cuts = 0
        self._server = _QuietServer(("127.0.0.1", 0), self._handler())
        self._server.daemon_threads = True
        self._thread = threading.Thread(target=self._server.serve_forever, daemon=True)
        self._thread.start()

    @property
    def base(self) -> str:
        return f"http://127.0.0.1:{self._server.server_address[1]}"

    def url(self, kind: str, name: str) -> str:
        return f"{self.base}/{kind}/{name}"

    def data_requests(self, name: str) -> list[tuple[str, str | None]]:
        """Requests for `name` other than the one-byte probes."""
        return [(p, r) for p, r in self.log if name in p and r != "bytes=0-0"]

    def close(self) -> None:
        self._server.shutdown()
        self._server.server_close()

    def _handler(self):
        state = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *args):  # quiet
                pass

            def _send(self, code: int, body: bytes = b"", headers: dict | None = None) -> None:
                self.send_response(code)
                for k, v in (headers or {}).items():
                    self.send_header(k, v)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                if body:
                    self.wfile.write(body)

            def do_GET(self):  # noqa: N802
                state.log.append((self.path, self.headers.get("Range")))
                path, _, query = self.path.partition("?")
                kind, _, name = path.strip("/").partition("/")
                if kind == "redirect":
                    state.sig += 1
                    return self._send(302, headers={"Location": f"/signed/{name}?sig={state.sig}"})
                if kind == "signed":
                    sig = int(query.split("=", 1)[1]) if "=" in query else -1
                    if sig < state.valid_sig:
                        return self._send(403, b"<Error>Request has expired</Error>")
                    return self._serve(name, ranges=True)
                if kind == "files":
                    return self._serve(name, ranges=True)
                if kind == "noranges":
                    return self._serve(name, ranges=False)
                if kind == "busy":
                    if state.busy > 0:
                        state.busy -= 1
                        return self._send(503, b"busy")
                    return self._serve(name, ranges=True)
                if kind == "flaky":
                    return self._serve(name, ranges=True, cut=True)
                return self._send(404, b"unknown")

            def _serve(self, name: str, *, ranges: bool, cut: bool = False) -> None:
                data = state.files.get(name)
                if data is None:
                    return self._send(404, b"missing")
                rng = self.headers.get("Range")
                headers = {}
                if ranges and rng:
                    m = re.match(r"bytes=(\d+)-(\d*)$", rng)
                    start = int(m.group(1))
                    end = min(int(m.group(2)) if m.group(2) else len(data) - 1, len(data) - 1)
                    if start >= len(data):
                        return self._send(416, headers={"Content-Range": f"bytes */{len(data)}"})
                    body, code = data[start : end + 1], 206
                    headers = {"Content-Range": f"bytes {start}-{end}/{len(data)}", "Accept-Ranges": "bytes"}
                else:
                    body, code = data, 200
                if cut and state.cuts > 0 and len(body) > 10:
                    state.cuts -= 1
                    self.send_response(code)
                    for k, v in headers.items():
                        self.send_header(k, v)
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body[: len(body) // 2])
                    self.wfile.flush()
                    self.close_connection = True
                    try:
                        self.connection.shutdown(socket.SHUT_RDWR)
                    except OSError:
                        pass
                    return
                return self._send(code, body, headers)

        return Handler


@pytest.fixture
def file_server():
    server = FileServer()
    yield server
    server.close()


@pytest.fixture
def plenty_of_disk(monkeypatch):
    """The disk guard sees 1 TB free, so tests do not depend on this machine's free space."""
    import fetch_remote

    monkeypatch.setattr(fetch_remote, "free_bytes", lambda path=None: 10**12)


@pytest.fixture
def data_root(tmp_path, monkeypatch, plenty_of_disk):
    """IMAGING_DATA_ROOT in a temporary folder (outside the repository and OneDrive)."""
    root = tmp_path / "swdata"
    monkeypatch.setenv("IMAGING_DATA_ROOT", str(root))
    return root
