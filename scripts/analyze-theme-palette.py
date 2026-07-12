"""Extract dominant palette colors from theme frame PNGs."""
import json
import sys
from collections import Counter
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    print(json.dumps({"error": "Pillow not installed; run: pip install Pillow"}))
    sys.exit(0)


def rgb_to_hex(r, g, b):
    return f"#{r:02x}{g:02x}{b:02x}"


def quantize(img, step=24):
    w, h = img.size
    img = img.convert("RGB").resize((min(160, w), min(120, h)))
    pixels = list(img.getdata())
    buckets = Counter()
    for r, g, b in pixels:
        # skip near-white/near-black noise
        if r > 245 and g > 245 and b > 245:
            continue
        if r < 12 and g < 12 and b < 12:
            continue
        key = (r // step * step, g // step * step, b // step * step)
        buckets[key] += 1
    top = buckets.most_common(12)
    return [{"hex": rgb_to_hex(*k), "weight": w} for k, w in top]


def analyze_frame(path: Path):
    img = Image.open(path)
    colors = quantize(img)
    return {"file": path.name, "size": list(img.size), "colors": colors}


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"error": "usage: analyze-theme-palette.py <frames-dir>"}))
        sys.exit(1)

    frame_dir = Path(sys.argv[1])
    frames = sorted(frame_dir.glob("t*.png"))
    if not frames:
        frames = sorted(frame_dir.glob("*.png"))[:5]

    per_frame = [analyze_frame(f) for f in frames]
    merged = Counter()
    for fr in per_frame:
        for c in fr["colors"]:
            merged[c["hex"]] += c["weight"]

    dominant = [{"hex": h, "weight": w} for h, w in merged.most_common(8)]
    bg_guess = dominant[0]["hex"] if dominant else "#eaf1ea"
    acc_guess = dominant[1]["hex"] if len(dominant) > 1 else "#3d8c61"
    txt_guess = dominant[-1]["hex"] if len(dominant) > 2 else "#1e3a2b"

    print(json.dumps({
        "dominant": dominant,
        "suggested": {
            "bg": bg_guess,
            "accent": acc_guess,
            "text": txt_guess,
        },
        "frames": per_frame,
    }))


if __name__ == "__main__":
    main()
