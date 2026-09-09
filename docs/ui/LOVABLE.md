# Lovable UI studio — brand contract

Lovable is a **visual studio** for this repo. It must not become the app runtime.

This product is **Next.js 16 (App Router)** + a Node MCP/API on port 3333. Lovable builds Vite + React + Tailwind and **cannot import** this GitHub repo. Approved screens are generated in a separate Lovable project, then **ported** into existing CSS/components. Do not rewrite routing, auth, Prisma, or `/api/*`.

## Product names

- Public medical UI: **Willow** (report helper, forest/sage)
- Platform chrome: **Agents Assemble** / doctor–patient Soft Wellness
- Auth: “Welcome back” / “Create account” (keep these strings — Playwright asserts them)

## Tokens (source of truth)

Copy from [`frontend/styles/themes.css`](../../frontend/styles/themes.css). Dark is default (`data-theme="dark"`). Light is the counterpart. One indigo accent in both modes.

| Token | Dark | Light | Use |
|-------|------|-------|-----|
| `--c1` | `#08090a` | `#fbfbfb` | Page void |
| `--c2` | `#0e0f11` | `#ffffff` | Raised surface |
| `--c3` | `#141517` | `#ffffff` | Nested surface |
| `--surface2` | `#191a1d` | `#f4f4f5` | Inputs, wells |
| `--bdr` | `rgba(255,255,255,0.08)` | `#e8e8ea` | Hairline |
| `--bdr2` | `rgba(255,255,255,0.14)` | `#d9d9dc` | Stronger edge |
| `--txt` | `#f7f8f8` | `#1a1b1e` | Body |
| `--txt2` | `#9ca0a8` | `#6b7280` | Secondary |
| `--txt3` | `#62666d` | `#9ca3af` | Tertiary |
| `--acc` | `#5e6ad2` | `#5e6ad2` | Accent (indigo) |
| `--acc2` | `#8a93e8` | `#4d58c4` | Accent lift |
| `--on-acc` | `#ffffff` | `#ffffff` | Text on accent |
| `--r` / `--r2` / `--r3` | `8px` / `6px` / `12px` | same | Radius |
| `--ring` | indigo 45% | indigo 40% | Focus |

Risk: `--risk-low` lime, `--risk-med` gold, `--risk-high` rose.

Do **not** invent a purple-glow dashboard, cream-and-terracotta editorial theme, or newspaper broadsheet. Stay on these tokens.

## Typography

Loaded in [`frontend/app/layout.tsx`](../../frontend/app/layout.tsx):

- UI: **Inter** (`--font-sans` / `--font-body`)
- Display / wellness titles: **Cormorant Garamond** (`--font-serif`)
- Mono: **DM Mono**
- Auth headings may use `--font-serif`; body stays Inter
- Platform Soft Wellness sidebar uses **DM Sans** at 13.5px
- Report (Willow) titles: Cormorant Garamond, forest ink — not the indigo app chrome

## Shells to preserve (do not restyle into cards-in-a-dashboard)

1. **Auth** — centered glass card on `--c1` with faint indigo radial wash. Tabs Sign in / Sign up. Patient | Doctor role toggle on signup. Keep `auth-*` class names.
2. **Platform** — `.platform-root[data-wellness="soft"]`: mint `#f6f8f5`, 248px sage sidebar, `#e8f0e9` active nav. Patient home is one composition, not a KPI dashboard.
3. **Report analyzer** — `.willow-report`: forest `#3c5948`, sage, cream `#f7f8f5`, 220px white sidebar, forest top bar, heading **Lab report helper**.

## Porting rules

- Change look in [`frontend/styles/themes.css`](../../frontend/styles/themes.css) and the screen CSS files — not a new Tailwind app.
- Screen CSS: [`auth.css`](../../frontend/styles/auth.css), [`platform.css`](../../frontend/styles/platform.css), [`soft-wellness-shell.css`](../../frontend/styles/soft-wellness-shell.css), Willow block in [`stunning.css`](../../frontend/styles/stunning.css).
- Markup only when class names stay compatible with Playwright (`form` submit, `button.auth-tab`, `button.auth-role-btn`, labeled Email / Password / Full name).
- One screen at a time. After each port: `npm run test:playwright`.
- Never paste PHI, `.env` values, or API keys into Lovable.

## MCP

Project config: [`.cursor/mcp.json`](../../.cursor/mcp.json) → `https://mcp.lovable.dev`. Sign in (OAuth) on first tool call. `create_project` / `send_message` use Lovable credits.

Do **not** GitHub-sync a Lovable project onto this Next.js repo (Lovable creates a **new** repo and will fight the tree).

After creating the studio project, set its knowledge to this document (`set_project_knowledge`).

## Studio prompt

Use [`lovable-studio-prompt.md`](lovable-studio-prompt.md) as `create_project` `initial_message`.
