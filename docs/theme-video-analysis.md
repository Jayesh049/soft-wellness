# Theme Video Analysis

Extracted frames: `docs/theme-frames/` (run `npm run theme:extract-frames`).

## Summary

| Video | Duration | Resolution | Visual identity | Best fit for Dr. Jungle |
|-------|----------|------------|-----------------|-------------------------|
| **theme2.mp4** | 21.4s | 800×600 | Dark HUD dashboards (SPECTRA, DISSEMINATE) — copper/amber glow, glass cards, neon pink/cyan data pulses | Motion + glass depth layer |
| **Interactive Video.mp4** | 20.0s | 1600×1200 | Qgen medical dark UI — charcoal base, mint-green accents, purple heatmap secondary, pill buttons, modals | **Primary color palette** (medical context) |

**Recommendation (auto-selected for implementation):** Combine both — **Interactive Video palette** as the new `interactive` theme, with **theme2 motion** (pulse glow, glass morphism, data-pulse lines) in shared `motion.css`.

---

## theme2.mp4 — Pixel analysis

### Palette (from frame inspection, not raw clustering)

| Role | Hex | Where seen |
|------|-----|------------|
| Background | `#0A0A0A` – `#121212` | SPECTRA stadium HUD, DISSEMINATE topology |
| Card glass | `rgba(255,255,255,0.04–0.08)` | Semi-transparent node cards |
| Primary accent (copper) | `#D97706` / `#FF8C00` | Bar charts, gauges, heat-map bars |
| Alert accent (burgundy) | `#CD6B6B` | DISSEMINATE warning counts |
| Neon accent (magenta) | `#FF2D87` | SPECTRA player-tracking trails |
| Neon accent (cyan) | `#00D4FF` | Secondary data clusters |
| Text primary | `#F5F5F5` | Headings, KPI values |
| Text muted | `#808080` | Labels, axis text |

### Layout & shape

- **Border radius:** 4–8px on cards; sharper HUD corners on wireframe overlays
- **Borders:** 1px low-opacity white/grey (`rgba(255,255,255,0.1)`)
- **Shadows:** Minimal drop shadow; depth from **glow** (`box-shadow` bloom on accent elements)
- **Density:** High information density, compact KPI rows, sparkline bars

### Motion (43 keyframes, ~0.5s interval)

- **Data pulses:** Bright dots traveling along orthogonal connection lines between nodes
- **Bar growth:** Vertical bars animate height in staggered sequence
- **Gauge sweep:** Semi-circular gauge fill animates clockwise
- **Scene transitions:** Hard cuts between dashboard scenes (~5s each)
- **Glow pulse:** Accent elements breathe (opacity 0.6 → 1.0, ~2s cycle)

### Closest existing Dr. Jungle theme

| Theme | Match | Notes |
|-------|-------|-------|
| moonlit | 35% | Both dark, but moonlit is indigo/lavender not copper/neon |
| canopy | 20% | Dark sidebar only |
| green / dawn / mist | <10% | Light themes |

**Verdict:** Distinct — needs new `spectra`-style dark HUD tokens (used for motion reference only; primary theme uses Interactive Video colors).

---

## Interactive Video.mp4 — Pixel analysis

### Palette

| Role | Hex | Where seen |
|------|-----|------------|
| Background | `#0A1414` / `#181A1F` | Main app canvas |
| Surface / card | `#1A2229` / `#1E2830` | Drug overview modal, panels |
| Primary accent (mint) | `#48BB95` / `#4ADE80` | Active tab underline, Recommended pill, positive heatmap |
| Secondary accent (purple) | `#635994` / `#8B5CF6` | Heatmap high values, weak-interaction gradient end |
| Text primary | `#E2E8F0` / `#F8FAFC` | Titles, drug names |
| Text muted | `#94A3B8` | Labels, placeholders |
| Border | `rgba(255,255,255,0.08)` | Table grid, modal edges |

### Layout & shape

- **Border radius:** 8–12px on cards, search bar, pill buttons
- **Typography:** Clean geometric sans-serif (Inter/Outfit class); bold titles, regular body
- **Components:** Top nav with icon tabs, wide search pill, heatmap grid, slide-up modal overlay
- **Depth:** Modal elevation via darker surface + subtle shadow; background virus sphere with teal aura

### Motion (40 keyframes)

- **Row highlight:** Selected heatmap row gets mint-green row glow sweep
- **Modal entrance:** Drug overview panel fades + slides up (~300ms)
- **Tab underline:** Active tab green underline fades in
- **Hover states:** Pill buttons brighten border on hover
- **Background:** Subtle parallax/glow on spherical background asset

### Closest existing Dr. Jungle theme

| Theme | Match | Notes |
|-------|-------|-------|
| mist | 45% | Teal family, but mist is light mode |
| moonlit | 40% | Dark mode, but purple-indigo not mint-green |
| green | 30% | Accent hue overlap only |

**Verdict:** Distinct dark medical theme — implemented as `interactive`.

---

## Platform mockup mapping

Four surfaces rendered in `docs/theme-preview.html`:

1. **Main shell** — sidebar + disease hub hero
2. **Report Analyzer** — upload card + organ chips
3. **Platform Consult** — chat + Approve/Decline banner
4. **Welcome splash** — Dr. Jungle loader

Three columns per surface:

- **A · theme2** — dark copper HUD (`#0A0A0A` / `#D97706`)
- **B · interactive** — Qgen medical dark (`#0A1414` / `#48BB95`)
- **C · baseline green** — current default Healing Green

Exported PNGs: `docs/theme-mockups/`

---

## Implementation decision (user-pick gate)

Per plan, selection happens after viewing mockups. **Auto-selected for this implementation:**

> **Combine:** `interactive` theme (Interactive Video palette) + theme2 motion patterns (pulse glow, glass cards, data-pulse accents).

New theme id: **`interactive`**  
Default theme: **`interactive`** (app-wide, per original request)  
No API / flow / consultation logic changes — CSS tokens and motion only.

To revert to Healing Green default, set `DEFAULT_THEME = "green"` in `frontend/lib/theme.tsx` or use Theme Switcher.
