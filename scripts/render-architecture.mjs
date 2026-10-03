/**
 * Render the architecture diagram as an SVG from a small list of boxes and
 * arrows, so the picture can be redrawn by editing data instead of geometry.
 *
 *   node scripts/render-architecture.mjs            -> docs/architecture/current.svg
 *   node scripts/render-architecture.mjs final      -> docs/architecture/final.svg
 *
 * Box kinds: "box" (code), "store" (keeps state), "external" (not ours), "removed", "new".
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const variant = process.argv[2] === "final" ? "final" : "current";

const W = 1180;
const BOX_H = 64;

/** Rows from top to bottom. Each box: id, label lines, x, width, kind. */
const ROWS = [
  {
    title: "Client",
    y: 60,
    boxes: [
      { id: "browser", lines: ["Browser"], x: 80, w: 200 },
      { id: "mcpclient", lines: ["MCP clients", "(Claude, Cursor, Inspector)"], x: 820, w: 260, kind: "external" },
    ],
  },
  {
    title: "Frontend  ·  Next.js 16 (port 3001)",
    y: 180,
    boxes: [
      { id: "next", lines: ["App Router pages", "/hub /diseases /report /chat /history /about"], x: 80, w: 360 },
      { id: "platformapp", lines: ["/platform shell (PlatformApp.tsx)", "home, profile, reminders + marketplace"], x: 470, w: 300 },
    ],
  },
  {
    title: "Backend  ·  Node + TypeScript on node:http (port 3333)",
    y: 320,
    boxes: [
      { id: "httpapi", lines: ["src/api/httpApi.ts", "diseases, report, chat, answers"], x: 80, w: 270 },
      { id: "platformapi", lines: ["src/api/doctorPlatformApi.ts", "auth, profile, reminders + marketplace"], x: 370, w: 300 },
      { id: "journal", lines: ["src/api/journalApi.ts", "journal entries, notes"], x: 690, w: 200 },
      { id: "mcp", lines: ["src/mcp (tools, /mcp)", "Streamable HTTP"], x: 910, w: 200 },
    ],
  },
  {
    title: "Domain logic",
    y: 460,
    boxes: [
      { id: "registry", lines: ["src/diseases/registry.ts", "20 diseases, predictors"], x: 80, w: 250 },
      { id: "report", lines: ["src/report", "lab extraction, ranges, organs"], x: 350, w: 250 },
      { id: "rag", lines: ["src/rag + src/llm", "retrieval, grounded chat"], x: 620, w: 230 },
      { id: "care", lines: ["src/care, src/ayurveda", "care plan, library"], x: 870, w: 240 },
    ],
  },
  {
    title: "State and services we run",
    y: 600,
    boxes: [
      { id: "pg", lines: ["Postgres (Prisma)", "31 migrations"], x: 80, w: 230, kind: "store" },
      { id: "artifacts", lines: ["ml/artifacts", "trained model files"], x: 330, w: 210, kind: "store" },
      { id: "imaging", lines: ["Imaging sidecar (Flask)", "port 8091, TorchScript"], x: 560, w: 250 },
      { id: "corpus", lines: ["Disease-corpus sidecar", "port 8090"], x: 830, w: 250 },
    ],
  },
  {
    title: "Outside services",
    y: 730,
    boxes: [
      { id: "llm", lines: ["LLM providers", "Groq, Gemini, OpenAI"], x: 80, w: 250, kind: "external" },
      { id: "pay", lines: ["Stripe, Razorpay", "(marketplace only)"], x: 350, w: 230, kind: "external" },
      { id: "google", lines: ["Google sign-in, Maps", "DigiLocker"], x: 600, w: 230, kind: "external" },
      { id: "neon", lines: ["Neon (production DB)"], x: 850, w: 230, kind: "external" },
    ],
  },
];

/** from -> to, with an optional label. */
const EDGES = [
  ["browser", "next"],
  ["browser", "platformapp"],
  ["mcpclient", "mcp"],
  ["next", "httpapi", "/api rewrite"],
  ["platformapp", "platformapi", "/api/platform"],
  ["platformapp", "journal"],
  ["httpapi", "registry"],
  ["httpapi", "report"],
  ["httpapi", "rag"],
  ["mcp", "registry"],
  ["mcp", "care"],
  ["platformapi", "pg"],
  ["journal", "pg"],
  ["registry", "imaging", "imaging predict"],
  ["registry", "artifacts"],
  ["report", "pg"],
  ["rag", "pg"],
  ["rag", "llm"],
  ["imaging", "artifacts"],
  ["platformapi", "pay"],
  ["platformapi", "google"],
  ["pg", "neon", "prod"],
];

/** What Phase 1 removed, and the marketplace switch; shown on the current variant so the delta is visible. */
const NOTES =
  variant === "final"
    ? []
    : [
        "Removed in Phase 1: healer API, /agents, /mcp-tester, /medical-hub, /flashcards, the static /tester and /platform pages, wipe-all DELETE /api/answers.",
        "Marketplace on by default (doctors, care team, consultations, ratings, board, tips, billing, DigiLocker); FEATURE_MARKETPLACE=0 parks it.",
        "Saved answers now belong to the signed-in user; dev mode can no longer land on the production database.",
      ];

const COLORS = {
  bg: "#f6f4ee",
  band: "#ece8dd",
  ink: "#27332b",
  muted: "#5f6b62",
  box: "#ffffff",
  boxStroke: "#9aa79d",
  store: "#e4eefb",
  storeStroke: "#6f8fbd",
  external: "#fbf3e2",
  externalStroke: "#b99a55",
  arrow: "#4b63d6",
};

const esc = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const boxIndex = new Map();
for (const row of ROWS) for (const box of row.boxes) boxIndex.set(box.id, { ...box, y: row.y });

function drawBox(box, y) {
  const kind = box.kind || "box";
  const fill = kind === "store" ? COLORS.store : kind === "external" ? COLORS.external : COLORS.box;
  const stroke = kind === "store" ? COLORS.storeStroke : kind === "external" ? COLORS.externalStroke : COLORS.boxStroke;
  const dash = kind === "external" ? ' stroke-dasharray="6 4"' : "";
  const cx = box.x + box.w / 2;
  let shape;
  if (kind === "store") {
    const ry = 9;
    shape =
      `<path d="M${box.x},${y + ry} v${BOX_H - 2 * ry} a${box.w / 2},${ry} 0 0 0 ${box.w},0 v-${BOX_H - 2 * ry} a${box.w / 2},${ry} 0 0 0 -${box.w},0 z" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>` +
      `<path d="M${box.x},${y + ry} a${box.w / 2},${ry} 0 0 0 ${box.w},0" fill="none" stroke="${stroke}" stroke-width="1.5"/>`;
  } else {
    shape = `<rect x="${box.x}" y="${y}" width="${box.w}" height="${BOX_H}" rx="12" fill="${fill}" stroke="${stroke}" stroke-width="1.5"${dash}/>`;
  }
  const firstY = y + (box.lines.length === 1 ? 38 : 28) + (kind === "store" ? 4 : 0);
  const text = box.lines
    .map((line, i) => {
      const weight = i === 0 ? 600 : 400;
      const size = i === 0 ? 13.5 : 11.5;
      const color = i === 0 ? COLORS.ink : COLORS.muted;
      return `<text x="${cx}" y="${firstY + i * 18}" text-anchor="middle" font-size="${size}" font-weight="${weight}" fill="${color}">${esc(line)}</text>`;
    })
    .join("");
  return shape + text;
}

function drawEdge([fromId, toId, label]) {
  const from = boxIndex.get(fromId);
  const to = boxIndex.get(toId);
  if (!from || !to) throw new Error(`Unknown box in edge ${fromId} -> ${toId}`);
  const x1 = from.x + from.w / 2;
  const y1 = from.y + BOX_H;
  const x2 = to.x + to.w / 2;
  const y2 = to.y;
  const midY = (y1 + y2) / 2;
  const line = `<path d="M${x1},${y1} C${x1},${midY} ${x2},${midY} ${x2},${y2 - 4}" fill="none" stroke="${COLORS.arrow}" stroke-width="1.4" marker-end="url(#arrow)" opacity="0.8"/>`;
  const text = label
    ? `<text x="${(x1 + x2) / 2 + 6}" y="${midY - 4}" font-size="10.5" fill="${COLORS.arrow}">${esc(label)}</text>`
    : "";
  return line + text;
}

const lastRow = ROWS[ROWS.length - 1];
const notesTop = lastRow.y + BOX_H + 50;
const H = notesTop + NOTES.length * 20 + 70;

const bands = ROWS.map(
  (row) =>
    `<rect x="40" y="${row.y - 30}" width="${W - 80}" height="${BOX_H + 44}" rx="16" fill="${COLORS.band}"/>` +
    `<text x="56" y="${row.y - 12}" font-size="11" font-weight="600" letter-spacing="0.08em" fill="${COLORS.muted}">${esc(row.title.toUpperCase())}</text>`,
).join("");

const legendY = H - 34;
const legend =
  `<rect x="56" y="${legendY - 12}" width="22" height="14" rx="4" fill="${COLORS.box}" stroke="${COLORS.boxStroke}"/><text x="84" y="${legendY}" font-size="11" fill="${COLORS.muted}">our code</text>` +
  `<rect x="160" y="${legendY - 12}" width="22" height="14" rx="4" fill="${COLORS.store}" stroke="${COLORS.storeStroke}"/><text x="188" y="${legendY}" font-size="11" fill="${COLORS.muted}">keeps state</text>` +
  `<rect x="280" y="${legendY - 12}" width="22" height="14" rx="4" fill="${COLORS.external}" stroke="${COLORS.externalStroke}" stroke-dasharray="4 3"/><text x="308" y="${legendY}" font-size="11" fill="${COLORS.muted}">outside our control</text>` +
  `<path d="M450,${legendY - 5} h28" stroke="${COLORS.arrow}" stroke-width="1.4" marker-end="url(#arrow)"/><text x="486" y="${legendY}" font-size="11" fill="${COLORS.muted}">calls</text>`;

const notes = NOTES.map(
  (note, i) => `<text x="56" y="${notesTop + i * 20}" font-size="12" fill="${COLORS.ink}">${esc(note)}</text>`,
).join("");

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="'DM Sans', 'Segoe UI', system-ui, sans-serif">
<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${COLORS.arrow}"/></marker></defs>
<rect width="${W}" height="${H}" fill="${COLORS.bg}"/>
<text x="40" y="26" font-size="17" font-weight="700" fill="${COLORS.ink}">Soft Wellness architecture (${variant})</text>
${bands}
${EDGES.map(drawEdge).join("\n")}
${ROWS.map((row) => row.boxes.map((box) => drawBox(box, row.y)).join("\n")).join("\n")}
${notes}
${legend}
</svg>
`;

const outDir = path.join(ROOT, "docs", "architecture");
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, `${variant}.svg`);
fs.writeFileSync(outFile, svg, "utf8");
console.log(`wrote ${path.relative(ROOT, outFile)}`);
