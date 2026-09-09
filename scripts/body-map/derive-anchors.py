"""
Body Map anchor tooling — derive and verify organ marker positions against the
layer plates actually shipped under frontend/public/body-map/ui/.

Why this exists: the anchors in frontend/lib/body-map-data.ts have silently
broken twice now, both times because the artwork was replaced without
re-deriving them. First (2026-07-28) they came from body-map-master.png, a full
head-to-FEET figure, and the cinema art became a head-to-mid-thigh crop. Then
(2026-08-02) the view switched to per-gender layer plates whose MALE and FEMALE
figures are framed completely differently — male is a thigh crop filling the
frame width, female is a head-to-feet figure occupying the middle ~55%. One
anchor table cannot serve both, hence --gender.

Usage (Python 3 + Pillow):
    python scripts/body-map/derive-anchors.py --gender male   --plate organs --grid
    python scripts/body-map/derive-anchors.py --gender female --plate organs --crop abdomen
    python scripts/body-map/derive-anchors.py --gender female --plate urinary --verify
    python scripts/body-map/derive-anchors.py --gender male   --bbox

Outputs land in docs/implementation-log/assets/.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
UI_DIR = ROOT / "frontend" / "public" / "body-map" / "ui"
DATA_TS = ROOT / "frontend" / "lib" / "body-map-data.ts"
OUT_DIR = ROOT / "docs" / "implementation-log" / "assets"

# Normalised anchor space used by body-map-data.ts / BodyMapCinema.tsx.
VIEW_W = 400
VIEW_H = 600

PLATES = ("organs", "urinary", "reproductive", "clean")

# Named crops in VIEW units (x0, y0, x1, y1) for close inspection. The two
# figures share no framing, so each gender needs its own boxes.
CROPS = {
    "male": {
        "head": (140, 20, 270, 150),
        "neck": (160, 110, 250, 190),
        "chest": (120, 170, 290, 320),
        "abdomen": (120, 290, 290, 440),
        "pelvis": (130, 420, 280, 540),
        "arms": (40, 200, 360, 420),
        "full": (0, 0, VIEW_W, VIEW_H),
    },
    "female": {
        "head": (165, 5, 235, 70),
        "neck": (175, 60, 225, 105),
        "chest": (150, 100, 250, 190),
        "abdomen": (150, 175, 250, 275),
        "pelvis": (155, 260, 245, 330),
        "arms": (80, 90, 320, 300),
        "legs": (140, 280, 265, 580),
        "full": (0, 0, VIEW_W, VIEW_H),
    },
}


def plate_path(gender: str, plate: str) -> Path:
    name = f"{gender}-body-clean.png" if plate == "clean" else f"{gender}-layer-{plate}.png"
    return UI_DIR / name


def load_image(gender: str, plate: str) -> Image.Image:
    p = plate_path(gender, plate)
    if not p.exists():
        sys.exit(f"missing artwork: {p}")
    return Image.open(p).convert("RGB")


def figure_bbox(gender: str, plate: str, thresh: int = 28) -> dict:
    """
    Bounding box of the drawn figure, in px and VIEW units.

    This is the number that catches an artwork swap: if the silhouette box
    moves, every anchor derived against the old plate is stale.
    """
    img = load_image(gender, plate).convert("L")
    w, h = img.size
    px = img.load()
    live_rows = [
        y for y in range(0, h, 4) if sum(1 for x in range(0, w, 4) if px[x, y] > thresh) > 3
    ]
    live_cols = [
        x for x in range(0, w, 4) if sum(1 for y in range(0, h, 4) if px[x, y] > thresh) > 3
    ]
    if not live_rows or not live_cols:
        sys.exit(f"{gender}/{plate}: no figure found above threshold {thresh}")
    x0, x1 = live_cols[0], live_cols[-1]
    y0, y1 = live_rows[0], live_rows[-1]
    return {
        "gender": gender,
        "plate": plate,
        "px": [x0, y0, x1, y1],
        "view": [
            round(x0 / w * VIEW_W, 1),
            round(y0 / h * VIEW_H, 1),
            round(x1 / w * VIEW_W, 1),
            round(y1 / h * VIEW_H, 1),
        ],
    }


def font(size: int) -> ImageFont.ImageFont:
    for name in ("consola.ttf", "arial.ttf", "DejaVuSans.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


def to_px(img: Image.Image, x: float, y: float) -> tuple[float, float]:
    """VIEW-space (400x600) -> pixel space of the artwork."""
    return x / VIEW_W * img.width, y / VIEW_H * img.height


def render_grid(gender: str, plate: str, step: int = 20) -> Path:
    """Overlay a labelled 400x600 grid so anchors can be read off by eye."""
    img = load_image(gender, plate)
    draw = ImageDraw.Draw(img, "RGBA")
    f = font(16)
    fbold = font(20)

    for gx in range(0, VIEW_W + 1, step):
        px, _ = to_px(img, gx, 0)
        major = gx % 100 == 0
        draw.line(
            [(px, 0), (px, img.height)],
            fill=(0, 200, 255, 200 if major else 70),
            width=3 if major else 1,
        )
        if major:
            draw.text((px + 4, 6), str(gx), font=fbold, fill=(0, 230, 255, 255))

    for gy in range(0, VIEW_H + 1, step):
        _, py = to_px(img, 0, gy)
        major = gy % 50 == 0
        draw.line(
            [(0, py), (img.width, py)],
            fill=(255, 90, 160, 200 if major else 70),
            width=3 if major else 1,
        )
        if major:
            draw.text((6, py + 3), str(gy), font=fbold, fill=(255, 120, 180, 255))

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out = OUT_DIR / f"{gender}-{plate}-grid.png"
    img.save(out)
    return out


def render_crop(gender: str, plate: str, name: str, scale: int = 3) -> Path:
    """Zoomed, gridded crop of one body area, or an ad-hoc 'x0,y0,x1,y1' box."""
    boxes = CROPS[gender]
    if name in boxes:
        x0, y0, x1, y1 = boxes[name]
    elif name.count(",") == 3:
        x0, y0, x1, y1 = (float(v) for v in name.split(","))
        name = "box"
    else:
        sys.exit(f"unknown crop '{name}'. choose from: {', '.join(boxes)} or x0,y0,x1,y1")
    img = load_image(gender, plate)
    px0, py0 = to_px(img, x0, y0)
    px1, py1 = to_px(img, x1, y1)
    crop = img.crop((int(px0), int(py0), int(px1), int(py1)))
    crop = crop.resize((crop.width * scale // 2, crop.height * scale // 2), Image.LANCZOS)

    draw = ImageDraw.Draw(crop, "RGBA")
    f = font(14)
    sx = crop.width / (x1 - x0)
    sy = crop.height / (y1 - y0)
    for gx in range(int(x0), int(x1) + 1):
        if gx % 10:
            continue
        cx = (gx - x0) * sx
        draw.line([(cx, 0), (cx, crop.height)], fill=(0, 200, 255, 110), width=1)
        draw.text((cx + 3, 4), str(gx), font=f, fill=(0, 230, 255, 255))
    for gy in range(int(y0), int(y1) + 1):
        if gy % 10:
            continue
        cy = (gy - y0) * sy
        draw.line([(0, cy), (crop.width, cy)], fill=(255, 90, 160, 110), width=1)
        draw.text((4, cy + 2), str(gy), font=f, fill=(255, 120, 180, 255))

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out = OUT_DIR / f"{gender}-{plate}-crop-{name}.png"
    crop.save(out)
    return out


def _regions_from(chunk: str) -> list[dict]:
    regions: list[dict] = []
    rblock = re.search(r"regions:\s*\[(.*?)\]", chunk, re.S)
    if rblock:
        for r in re.finditer(r"\{([^}]*)\}", rblock.group(1)):
            vals = dict(re.findall(r"(\w+):\s*(-?[\d.]+)", r.group(1)))
            if {"cx", "cy", "rx", "ry"} <= vals.keys():
                regions.append({k: float(v) for k, v in vals.items()})
    return regions


def _nums(chunk: str) -> dict:
    out = {}
    for key in ("ax", "ay", "ax2", "ay2"):
        m = re.search(rf"\b{key}:\s*(-?[\d.]+)", chunk)
        out[key] = float(m.group(1)) if m else None
    return out


def _entries(body: str, key_re: str) -> list[tuple[str, str]]:
    """
    `key: { ... }` pairs at one nesting level, found by matching braces rather
    than by regex. A regex cannot do this: entries are written both inline
    (`brain: { ax: 200, ... }`) and multi-line, so there is no reliable
    closing delimiter to anchor on.
    """
    out: list[tuple[str, str]] = []
    for m in re.finditer(key_re, body):
        i = body.index("{", m.end() - 1)
        depth, j = 0, i
        while j < len(body):
            if body[j] == "{":
                depth += 1
            elif body[j] == "}":
                depth -= 1
                if depth == 0:
                    break
            j += 1
        out.append((m.group(1), body[i + 1 : j]))
    return out


def parse_organs(gender: str) -> list[dict]:
    """
    Pull ax / ay / ax2 / ay2 / regions (organs and their parts) out of the
    requested gender's geometry table in body-map-data.ts.

    Deliberately a source scrape: this is a dev tool, not part of the build, and
    it must not require a TS toolchain to run.
    """
    src = DATA_TS.read_text(encoding="utf-8")
    marker = f"const {gender.upper()}_GEOMETRY"
    if marker not in src:
        sys.exit(f"could not find {marker} in body-map-data.ts")
    start = src.index(marker)
    # The table is one object literal; take exactly it.
    i = src.index("{", src.index("= {", start))
    depth, j = 0, i
    while j < len(src):
        if src[j] == "{":
            depth += 1
        elif src[j] == "}":
            depth -= 1
            if depth == 0:
                break
        j += 1
    body = src[i + 1 : j]

    organs: list[dict] = []
    for slug, chunk in _entries(body, r'\n  "?([a-z][a-z-]*)"?:\s*\{'):
        # Split organ-level fields from the nested `parts:` map so an organ's
        # ax/ay is never read out of one of its parts.
        pidx = chunk.find("parts:")
        own = chunk[:pidx] if pidx >= 0 else chunk
        parts = [
            {"id": pid, **_nums(pchunk), "regions": _regions_from(pchunk)}
            for pid, pchunk in _entries(chunk[pidx:], r'\n      "?([a-z][a-z-]*)"?:\s*\{')
        ] if pidx >= 0 else []

        organs.append(
            {
                "slug": slug,
                "label": slug,
                **_nums(own),
                "regions": _regions_from(own),
                "parts": parts,
            }
        )
    return organs


TONE = (255, 214, 106)
PART_TONE = (120, 200, 255)


def render_verify(gender: str, plate: str) -> tuple[Path, list[dict]]:
    """Draw current anchors + regions onto the artwork for visual QA."""
    organs = parse_organs(gender)
    img = load_image(gender, plate)
    draw = ImageDraw.Draw(img, "RGBA")
    f = font(19)
    fp = font(15)

    def marker(ax, ay, tag, tone, rad, fnt):
        if ax is None or ay is None:
            return
        x, y = to_px(img, ax, ay)
        draw.ellipse([x - rad, y - rad, x + rad, y + rad], outline=tone, width=3)
        draw.ellipse([x - 3, y - 3, x + 3, y + 3], fill=tone)
        tw = draw.textlength(tag, font=fnt)
        draw.rectangle([x + rad + 3, y - 13, x + rad + 9 + tw, y + 12], fill=(0, 0, 0, 190))
        draw.text((x + rad + 6, y - 10), tag, font=fnt, fill=tone)

    for i, o in enumerate(organs, start=1):
        for region in o["regions"]:
            cx, cy = to_px(img, region["cx"], region["cy"])
            rx = region["rx"] / VIEW_W * img.width
            ry = region["ry"] / VIEW_H * img.height
            draw.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], outline=(90, 255, 160, 200), width=3)

        marker(o["ax"], o["ay"], f"{i} {o['label']}", TONE, 11, f)
        marker(o["ax2"], o["ay2"], f"{i} {o['label']}", TONE, 11, f)

        for part in o["parts"]:
            for region in part["regions"]:
                cx, cy = to_px(img, region["cx"], region["cy"])
                rx = region["rx"] / VIEW_W * img.width
                ry = region["ry"] / VIEW_H * img.height
                draw.ellipse(
                    [cx - rx, cy - ry, cx + rx, cy + ry], outline=(90, 160, 255, 150), width=2
                )
            marker(part["ax"], part["ay"], part["id"], PART_TONE, 7, fp)
            marker(part["ax2"], part["ay2"], part["id"], PART_TONE, 7, fp)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out = OUT_DIR / f"{gender}-{plate}-anchors.png"
    img.save(out)
    return out, organs


def render_preview(layout_file: Path, gender: str, plate: str) -> Path:
    """
    Draw the composed stage from geometry produced by preview-layout.mjs, which
    runs the shipped layoutPins()/regionMask() code. This is the closest thing
    to a browser screenshot available without a headless driver: same anchors,
    same de-overlap, same spotlight regions.
    """
    spec = json.loads(layout_file.read_text(encoding="utf-8"))
    stage_w = int(spec["stage"]["width"])
    stage_h = int(spec["stage"]["height"])
    b = spec["body"]

    canvas = Image.new("RGB", (stage_w, stage_h), (14, 13, 11))
    art = load_image(gender, plate).resize((int(b["width"]), int(b["height"])), Image.LANCZOS)
    box = (int(b["left"]), int(b["top"]))

    if spec["regions"]:
        # Dim the base, then paste the bright copy back through an elliptical
        # mask — the same effect the CSS mask-image produces.
        dim = art.point(lambda v: int(v * 0.4))
        canvas.paste(dim, box)
        bright = art.point(lambda v: min(255, int(v * 1.55)))
        mask = Image.new("L", art.size, 0)
        md = ImageDraw.Draw(mask)
        for r in spec["regions"]:
            cx = r["cx"] - b["left"]
            cy = r["cy"] - b["top"]
            rx, ry = r["rx"] * 1.35, r["ry"] * 1.35
            md.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=255)
        canvas.paste(bright, box, mask)
    else:
        canvas.paste(art, box)

    draw = ImageDraw.Draw(canvas, "RGBA")

    for r in spec["regions"]:
        draw.ellipse(
            [r["cx"] - r["rx"], r["cy"] - r["ry"], r["cx"] + r["rx"], r["cy"] + r["ry"]],
            outline=(255, 214, 106, 230),
            width=2,
        )

    for lead in spec["leaders"]:
        active = lead["slug"] == spec["selected"]
        draw.line(
            [tuple(p) for p in lead["points"]],
            fill=(255, 215, 106, 235) if active else (212, 175, 55, 90),
            width=2 if active else 1,
        )

    for h in spec["hotspots"]:
        active = h["slug"] == spec["selected"]
        rad = 9 if active else 6
        draw.ellipse(
            [h["x"] - rad, h["y"] - rad, h["x"] + rad, h["y"] + rad],
            outline=(255, 215, 106, 255) if active else (232, 210, 140, 150),
            fill=(255, 215, 106, 180) if active else None,
            width=2,
        )

    size = 13 if spec["viewport"] > 720 else 10
    f = font(size)
    for pin in spec["pins"]:
        active = pin["slug"] == spec["selected"]
        colour = (255, 233, 168, 255) if active else (239, 228, 201, 220)
        rad = 3
        draw.ellipse(
            [pin["x"] - rad, pin["y"] - rad, pin["x"] + rad, pin["y"] + rad],
            fill=(255, 215, 106, 255) if active else (212, 175, 55, 190),
        )
        tw = draw.textlength(pin["label"], font=f)
        tx = pin["x"] - 9 - tw if pin["side"] == "left" else pin["x"] + 9
        draw.text((tx, pin["y"] - size / 2 - 1), pin["label"], font=f, fill=colour)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out = OUT_DIR / f"preview-{gender}-{spec['viewport']}-{spec['selected']}.png"
    canvas.save(out)
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--gender", choices=("male", "female"), default="male")
    ap.add_argument("--plate", choices=PLATES, default="organs")
    ap.add_argument("--grid", action="store_true", help="write the labelled grid overlay")
    ap.add_argument("--crop", metavar="AREA", help="zoomed crop, or x0,y0,x1,y1")
    ap.add_argument("--verify", action="store_true", help="render current anchors + regions")
    ap.add_argument(
        "--bbox",
        action="store_true",
        help="print the drawn figure's bounding box for every plate of this gender",
    )
    ap.add_argument(
        "--preview",
        metavar="LAYOUT_JSON",
        help="render the composed stage from preview-layout.mjs output",
    )
    ap.add_argument("--json", action="store_true", help="dump parsed anchors as JSON")
    args = ap.parse_args()

    if not (args.grid or args.crop or args.verify or args.preview or args.json or args.bbox):
        ap.print_help()
        return

    if args.bbox:
        for plate in PLATES:
            if plate_path(args.gender, plate).exists():
                print(json.dumps(figure_bbox(args.gender, plate)))
    if args.grid:
        print(f"grid   -> {render_grid(args.gender, args.plate)}")
    if args.crop:
        print(f"crop   -> {render_crop(args.gender, args.plate, args.crop)}")
    if args.verify:
        out, organs = render_verify(args.gender, args.plate)
        parts = sum(len(o["parts"]) for o in organs)
        print(f"verify -> {out}  ({len(organs)} organs, {parts} parts)")
    if args.preview:
        print(f"preview -> {render_preview(Path(args.preview), args.gender, args.plate)}")
    if args.json:
        print(json.dumps(parse_organs(args.gender), indent=2))


if __name__ == "__main__":
    main()
