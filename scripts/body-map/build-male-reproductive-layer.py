"""Build male reproductive layer: body shell + penis/scrotum/testes/prostate."""
from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image, ImageEnhance, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
UI = ROOT / "frontend" / "public" / "body-map" / "ui"
ASSETS = Path(
    r"C:\Users\user\.cursor\projects\c-Users-user-Videos-MCPServer-2-MCPServer\assets"
)

SHELL = UI / "male-layer-urinary.png"
DONOR = ASSETS / "male-body-cinema-clean.png"
if not DONOR.exists():
    DONOR = UI / "male-body-clean.png"
OUT = UI / "male-layer-reproductive.png"
OUT_ASSETS = ASSETS / "male-layer-reproductive.png"


def resize_cover(im: Image.Image, size: tuple[int, int]) -> Image.Image:
    tw, th = size
    w, h = im.size
    scale = max(tw / w, th / h)
    nw, nh = max(1, int(w * scale)), max(1, int(h * scale))
    im = im.resize((nw, nh), Image.Resampling.LANCZOS)
    left = (nw - tw) // 2
    top = (nh - th) // 2
    return im.crop((left, top, left + tw, top + th))


def smoothstep(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / max(edge1 - edge0, 1e-6), 0, 1)
    return t * t * (3 - 2 * t)


def main() -> None:
    shell = Image.open(SHELL).convert("RGBA")
    donor = resize_cover(Image.open(DONOR).convert("RGBA"), shell.size)
    # Lift donor pelvic glow a bit so repro reads clearly on the dark shell.
    donor = ImageEnhance.Brightness(donor).enhance(1.12)
    donor = ImageEnhance.Color(donor).enhance(1.15)

    w, h = shell.size
    shell_a = np.asarray(shell).astype(np.float32)
    donor_a = np.asarray(donor).astype(np.float32)

    ys = np.linspace(0, 1, h)[:, None]  # (h, 1)
    xs = np.linspace(0, 1, w)[None, :]  # (1, w)

    # 1) Start from shell, crush urinary organ glow (kidneys/ureters/bladder).
    lum = shell_a[:, :, 0] * 0.3 + shell_a[:, :, 1] * 0.5 + shell_a[:, :, 2] * 0.2
    torso = smoothstep(0.32, 0.40, ys) * (1.0 - smoothstep(0.72, 0.82, ys))
    hot = np.clip((lum - 55) / 80, 0, 1) * torso
    mid_pelvis = smoothstep(0.62, 0.70, ys) * (1.0 - smoothstep(0.84, 0.92, ys))
    hot = np.maximum(hot, np.clip((lum - 60) / 70, 0, 1) * mid_pelvis)
    hot3 = hot[:, :, None]
    body = shell_a.copy()
    body[:, :, :3] = body[:, :, :3] * (1.0 - 0.92 * hot3) + 12.0 * hot3

    # 2) Strong pelvic gate for external + internal male repro from donor.
    pelvic = smoothstep(0.62, 0.70, ys) * (1.0 - smoothstep(0.93, 0.98, ys))
    center = 1.0 - np.clip(np.abs(xs - 0.50) / 0.22, 0, 1)
    center = center * center
    gate = pelvic * (0.40 + 0.60 * center)

    d_lum = donor_a[:, :, 0] * 0.25 + donor_a[:, :, 1] * 0.5 + donor_a[:, :, 2] * 0.25
    organ = np.clip((d_lum - 35) / 85, 0, 1)
    mix = np.clip(gate * (0.45 + 0.55 * organ), 0, 1)

    # Extra boost on the lowest mid band (penis / scrotum / testes).
    external = smoothstep(0.78, 0.84, ys) * (1.0 - smoothstep(0.94, 0.98, ys))
    external = external * (1.0 - np.clip(np.abs(xs - 0.50) / 0.16, 0, 1))
    mix = np.clip(mix + external * 0.55, 0, 1)
    mix3 = mix[:, :, None]

    out = body.copy()
    out[:, :, :3] = body[:, :, :3] * (1 - mix3) + donor_a[:, :, :3] * mix3
    out[:, :, 3] = np.maximum(body[:, :, 3], donor_a[:, :, 3] * mix)

    # Dim any remaining bright kidney-like blobs above y=0.6
    o_lum = out[:, :, 0] * 0.3 + out[:, :, 1] * 0.5 + out[:, :, 2] * 0.2
    upper_hot = np.clip((o_lum - 85) / 70, 0, 1) * (1.0 - smoothstep(0.60, 0.68, ys))
    out[:, :, :3] *= (1.0 - 0.75 * upper_hot)[:, :, None]

    img = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGBA")
    img = img.filter(ImageFilter.SMOOTH)
    img.save(OUT, optimize=True)
    OUT_ASSETS.parent.mkdir(parents=True, exist_ok=True)
    img.save(OUT_ASSETS, optimize=True)
    print(f"wrote {OUT} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
