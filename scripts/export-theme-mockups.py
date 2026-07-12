"""Export theme comparison mockup PNGs from extracted frames + palette swatches."""
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
FRAMES = ROOT / "docs" / "theme-frames"
OUT = ROOT / "docs" / "theme-mockups"
OUT.mkdir(parents=True, exist_ok=True)

VARIANTS = {
    "theme2": {
        "label": "theme2.mp4 (SPECTRA HUD)",
        "bg": "#0A0A0A",
        "surface": "#141414",
        "acc": "#D97706",
        "acc2": "#FF2D87",
        "txt": "#F5F5F5",
        "muted": "#808080",
        "frame": FRAMES / "theme2" / "t025.png",
    },
    "interactive": {
        "label": "Interactive Video (Qgen)",
        "bg": "#0A1414",
        "surface": "#1A2229",
        "acc": "#48BB95",
        "acc2": "#8B5CF6",
        "txt": "#E8EDF2",
        "muted": "#94A3B8",
        "frame": FRAMES / "interactive-video" / "t025.png",
    },
    "baseline-green": {
        "label": "Baseline · Healing Green",
        "bg": "#EAF1EA",
        "surface": "#FFFFFF",
        "acc": "#3D8C61",
        "acc2": "#C69A3C",
        "txt": "#1E3A2B",
        "muted": "#577061",
        "frame": FRAMES / "interactive-video" / "t000.png",
    },
}

SURFACES = [
    "Main Shell",
    "Report Analyzer",
    "Platform Consult",
    "Welcome Splash",
]


def load_font(size: int, bold: bool = False):
    for name in ["arialbd.ttf" if bold else "arial.ttf", "segoeui.ttf", "DejaVuSans.ttf"]:
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


def draw_mini_ui(draw, x, y, w, h, v, surface_name: str):
    bg, card, acc, acc2, txt, muted = (
        v["bg"], v["surface"], v["acc"], v["acc2"], v["txt"], v["muted"]
    )
    draw.rounded_rectangle([x, y, x + w, y + h], radius=12, fill=bg, outline=acc, width=1)

    # sidebar
    sw = int(w * 0.22)
    draw.rounded_rectangle([x + 8, y + 8, x + sw, y + h - 8], radius=8, fill=card)
    draw.text((x + 16, y + 16), "Dr. Jungle", fill=acc, font=load_font(11, True))

    cx = x + sw + 12
    cw = w - sw - 20

    if surface_name == "Main Shell":
        draw.rounded_rectangle([cx, y + 12, cx + cw, y + 72], radius=10, fill=card)
        draw.text((cx + 12, y + 22), "Disease Hub", fill=txt, font=load_font(13, True))
        draw.text((cx + 12, y + 42), "20 pipelines · Ayurveda · Yoga", fill=muted, font=load_font(9))
        for i, label in enumerate(["Brain", "Liver", "Heart"]):
            bx = cx + 12 + i * 88
            draw.rounded_rectangle([bx, y + 88, bx + 78, y + 130], radius=8, fill=card, outline=acc2 if i == 1 else muted, width=1)
            draw.text((bx + 10, y + 102), label, fill=txt, font=load_font(9))

    elif surface_name == "Report Analyzer":
        draw.rounded_rectangle([cx, y + 20, cx + cw, y + 90], radius=10, fill=card)
        draw.text((cx + 12, y + 32), "Upload lab report", fill=txt, font=load_font(11, True))
        draw.text((cx + 12, y + 52), "76 elements · 10 organ panels", fill=muted, font=load_font(9))
        for i, organ in enumerate(["Liver", "Kidney", "Heart", "Thyroid"]):
            ox = cx + 8 + (i % 2) * 100
            oy = y + 100 + (i // 2) * 34
            draw.rounded_rectangle([ox, oy, ox + 92, oy + 26], radius=12, fill=acc if organ == "Liver" else card, outline=acc, width=1)
            draw.text((ox + 10, oy + 7), organ, fill=("#0A1414" if organ == "Liver" and v["acc"] == "#48BB95" else txt), font=load_font(8))

    elif surface_name == "Platform Consult":
        draw.rounded_rectangle([cx, y + 14, cx + cw, y + 52], radius=8, fill=acc2, outline=acc, width=1)
        draw.text((cx + 10, y + 22), "Pending · Approve / Decline", fill=txt, font=load_font(9, True))
        draw.rounded_rectangle([cx, y + 62, cx + cw - 70, y + 88], radius=10, fill=card)
        draw.text((cx + 10, y + 72), "Patient: need consult on LDL", fill=txt, font=load_font(8))
        draw.rounded_rectangle([cx, y + 98, cx + cw - 20, y + 124], radius=10, fill=acc, outline=acc, width=1)
        draw.text((cx + 10, y + 108), "Doctor reply (after approve)", fill=("#0A1414" if v["acc"] == "#48BB95" else txt), font=load_font(8))

    else:  # Welcome Splash
        mid = x + w // 2
        draw.ellipse([mid - 28, y + 40, mid + 28, y + 96], outline=acc, width=2)
        draw.text((mid - 22, y + 58), "DJ", fill=acc, font=load_font(14, True))
        draw.text((mid - 52, y + 108), "Dr. Jungle Medical Hub", fill=txt, font=load_font(10, True))
        draw.text((mid - 36, y + 126), "Loading…", fill=muted, font=load_font(8))


def make_variant_sheet(slug: str, v: dict) -> Image.Image:
    W, H = 900, 1100
    img = Image.new("RGB", (W, H), "#111111")
    draw = ImageDraw.Draw(img)
    title_font = load_font(18, True)
    draw.text((20, 16), v["label"], fill="#FFFFFF", font=title_font)

    # source frame thumbnail
    if v["frame"].exists():
        frame = Image.open(v["frame"]).convert("RGB")
        frame.thumbnail((360, 200))
        img.paste(frame, (20, 44))

    swatch_y = 260
    for i, (name, color) in enumerate([("bg", v["bg"]), ("surface", v["surface"]), ("acc", v["acc"]), ("acc2", v["acc2"])]):
        sx = 20 + i * 100
        draw.rectangle([sx, swatch_y, sx + 80, swatch_y + 40], fill=color)
        draw.text((sx, swatch_y + 46), name, fill="#AAA", font=load_font(9))

    panel_w, panel_h = 400, 170
    for i, surface in enumerate(SURFACES):
        px = 20 + (i % 2) * (panel_w + 20)
        py = 320 + (i // 2) * (panel_h + 24)
        draw.text((px, py - 16), surface, fill="#CCC", font=load_font(11, True))
        draw_mini_ui(draw, px, py, panel_w, panel_h, v, surface)

    return img


def make_comparison_sheet() -> Image.Image:
    W, H = 2800, 2000
    img = Image.new("RGB", (W, H), "#0D0D0D")
    draw = ImageDraw.Draw(img)
    draw.text((40, 20), "Dr. Jungle Platform — Theme Comparison", fill="#FFFFFF", font=load_font(28, True))
    draw.text((40, 58), "Rows: app surfaces · Columns: theme2 | interactive | baseline green", fill="#888", font=load_font(14))

    col_x = [40, 960, 1880]
    variants = ["theme2", "interactive", "baseline-green"]

    for col, slug in enumerate(variants):
        v = VARIANTS[slug]
        draw.text((col_x[col], 100), v["label"], fill=v["acc"], font=load_font(16, True))
        if v["frame"].exists():
            fr = Image.open(v["frame"]).convert("RGB")
            fr.thumbnail((280, 160))
            img.paste(fr, (col_x[col], 130))

    for row, surface in enumerate(SURFACES):
        ry = 320 + row * 400
        draw.text((40, ry - 24), surface, fill="#DDD", font=load_font(14, True))
        for col, slug in enumerate(variants):
            mini = Image.new("RGB", (860, 360), "#111")
            md = ImageDraw.Draw(mini)
            draw_mini_ui(md, 10, 10, 840, 340, VARIANTS[slug], surface)
            img.paste(mini, (col_x[col], ry))

    return img


def main():
    for slug, v in VARIANTS.items():
        sheet = make_variant_sheet(slug, v)
        out = OUT / f"{slug}-variant.png"
        sheet.save(out)
        print(f"Wrote {out}")

    comp = make_comparison_sheet()
    comp_path = OUT / "comparison-sheet.png"
    comp.save(comp_path)
    print(f"Wrote {comp_path}")

    # summary json
    summary = {
        "variants": {k: {kk: vv for kk, vv in v.items() if kk != "frame"} for k, v in VARIANTS.items()},
        "surfaces": SURFACES,
        "recommendation": "interactive (palette) + theme2 motion",
    }
    (OUT / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
