"""Render the Soft Wellness architecture as an SVG from a node and edge list.

Usage: python docs/architecture/render_arch.py <out.svg> [--highlight id,id,...] [--strict]

Edit NODES, SPANS and EDGES to redraw for a later phase; --highlight marks new
or changed parts. No dependencies; plain SVG. Every fact in a box names the
file it comes from, so a reader can check it. The script warns when a line of
text is wider than its box, or when an arrow that skips a lane would cross a
box; --strict turns those warnings into a non-zero exit.
"""
import sys
from html import escape

W = 2100
BG = "#f4f6f8"
INK = "#1f2a33"
MUTED = "#5b6b78"
FLOW = "#2f6fdb"      # request flow arrows
EXT = "#9a6b00"       # calls to a separate process or an outside service
STORE = "#e3f0ff"
EXTFILL = "#fff7e6"
HILITE = "#d8f3dc"
HISTROKE = "#2d6a4f"
FONT = "Segoe UI, Helvetica, Arial, sans-serif"

TITLE = "Soft Wellness: architecture"
SUBTITLE = ("Branch ui-redesign, 2026-10-29. A request enters at the top and flows down the blue arrows; "
            "cylinders hold state; dashed boxes run outside the API process.")

# Each lane is a horizontal band, top to bottom.
LANES = [
    ("clients", "Clients"),
    ("edge", "Entry: the Next proxy, one Node HTTP server (port 3333) and MCP over stdio"),
    ("api", "API modules (src/api and src/mcp/tools.ts): URL to handler"),
    ("domain", "Domain logic"),
    ("data", "State: the database, process memory and tracked files"),
    ("ext", "Separate processes and outside services (dashed = not in the API process)"),
]

# Nodes: id, lane, title, lines, kind (box | store | ext)
NODES = [
    # clients
    ("mcpc", "clients", "MCP clients", [
        "stdio: src/index.ts, unless MCP_TRANSPORT=http, PORT or MCP_HTTP_PORT is set",
        "HTTP: POST /mcp with Authorization: Bearer <key from MCP_API_KEYS>",
        "src/index-mcp-http.ts serves only /mcp and /health",
    ], "box"),
    ("browser", "clients", "Browser: Next.js 16 frontend (React 19), port 3001", [
        "App Router: /, /login, /signup, /hub, /diseases/[slug], /report, /report/results,",
        "/chat, /history, /care/*, /platform/* (frontend/app)",
        "API calls use the relative /api path, so the httpOnly session cookie goes along (frontend/lib/api-base.ts)",
        "foods: every food surface runs one safety pipeline per report (frontend/lib/nutrition-context.ts)",
    ], "box"),
    # edge
    ("stdio", "edge", "MCP over stdio (src/mcp/server.ts)", [
        "StdioServerTransport, one local caller",
        "the stdio caller may run the corpus ingest and training tools",
        "tool calls are rate limited per caller (mcp-tools)",
    ], "box"),
    ("http", "edge", "src/mcp/httpServer.ts: one Node http server", [
        "security headers, CORS allowlist (CORS_ORIGINS), keep-alive 65 s",
        "refuses cross-site writes to /api/* before any route runs (403 csrf)",
        "/mcp: key check, session caps (MCP_MAX_SESSIONS), idle expiry",
        "REST /api/* through httpApi.ts; consult WebSocket at /socket.io",
    ], "box"),
    ("proxy", "edge", "Next proxy (frontend/next.config.js)", [
        "rewrites /api/:path* to MCP_API_BASE_URL",
        "(default http://127.0.0.1:3333)",
        "same origin for the browser",
    ], "box"),
    # api
    ("reportapi", "api", "Report routes (httpApi.ts)", [
        "POST /api/report/jobs: raw PDF, any size",
        "GET or DELETE /api/report/jobs/:id",
        "POST /api/report/analyze: text, CSV, XLSX",
        "or a base64 PDF (JSON body cap)",
        "upload rate limit on both",
    ], "box"),
    ("mcptools", "api", "MCP tools (src/mcp/tools.ts)", [
        "17 tools: patient facts, care gaps, risk table,",
        "care plan, yoga, manual flows q2 to q4, RAG,",
        "analyze_patient_report_pdf",
        "disease_corpus_ml_* tools are optional",
        "(they need DISEASE_ML_URL)",
    ], "box"),
    ("hubapi", "api", "Disease routes (httpApi.ts)", [
        "GET /api/diseases, /api/ml/status, /api/health",
        "POST /api/diseases/:slug/predict (predict limit)",
        "GET /api/diseases/:slug/care-plan",
        "no model: 503 with the reason, never a stand-in",
    ], "box"),
    ("chatapi", "api", "Chat and questions", [
        "patientChat.ts: POST /api/chat/patient",
        "qaAsk.ts, /api/rag/ask, /api/manual/q2 to q4",
        "a red-flag message gets a fixed answer:",
        "no model call, nothing stored (chat, rag limits)",
    ], "box"),
    ("evidenceapi", "api", "Evidence and foods (httpApi.ts)", [
        "GET /api/ayurveda/evidence,",
        "catalog, passage-page, yoga",
        "GET /api/nutrition/sources,",
        "organ-evidence",
        "passages from the Ayurveda books",
    ], "box"),
    ("journalapi", "api", "History and journal", [
        "/api/answers: saved answers of the",
        "signed-in user (src/answers/persist.ts)",
        "journalApi.ts: /api/journal entries,",
        "notes and reminders",
    ], "box"),
    ("platformapi", "api", "Platform (doctorPlatformApi.ts)", [
        "auth: register, login, Google, 2FA (TOTP),",
        "refresh, logout; cookie sessions; auth limits",
        "marketplace: doctors, consults, board, billing",
        "FEATURE_MARKETPLACE=0 parks it (404)",
    ], "box"),
    # domain
    ("jobs", "domain", "src/report/reportJobs.ts", [
        "in-memory queue, one process",
        "REPORT_JOB_CONCURRENCY",
        "PDFs at once (default 2),",
        "the rest wait in order",
        "results kept 30 minutes",
    ], "box"),
    ("analyzer", "domain", "Lab analyzer (src/report)", [
        "PDF text (pdf-parse), or OCR",
        "for scans (tesseract.js)",
        "rows, units, printed ranges",
        "interpretLab: age band, sex",
        "findings and organ report",
    ], "box"),
    ("care", "domain", "Care plan (src/care)", [
        "buildCarePlan(slug)",
        "medicines listed, no doses",
        "a child gets a plan for its",
        "age group, never an adult's",
        "doctor lookup in the database",
    ], "box"),
    ("diseases", "domain", "src/diseases", [
        "registry: 20 diseases",
        "(12 imaging, 6 clinical,",
        "2 signal); rules for the",
        "clinical and signal ones",
        "imagingSidecar.ts client",
    ], "box"),
    ("safety", "domain", "Safety and realtime", [
        "src/safety/redFlags.ts",
        "src/realtime: consult",
        "socket and consult limits",
    ], "box"),
    ("llm", "domain", "LLM and RAG", [
        "freeLlm.ts: Anthropic, then",
        "Groq, then Gemini (by key)",
        "patientChat.ts: Groq, Gemini,",
        "OpenAI, Anthropic, OpenRouter",
        "15 s deadline; quota per caller",
    ], "box"),
    ("ayu", "domain", "Ayurveda passages", [
        "src/api/nutrition.ts and",
        "src/rag/fileCorpusStore.ts:",
        "the local index answers first;",
        "the database only for books",
        "it lacks, behind a breaker",
    ], "box"),
    ("prisma", "domain", "Prisma client", [
        "src/lib/prisma.ts, one client",
        "used by platform, sessions,",
        "journal, answers, care,",
        "RAG and the consult socket",
    ], "box"),
    ("payid", "domain", "Payments and identity", [
        "PAYMENTS_MODE (mode.ts): by",
        "default sandbox in development,",
        "disabled in production",
        "stripe.ts, razorpay.ts,",
        "digilocker.ts, Google sign-in",
    ], "box"),
    # data
    ("memory", "data", "Process memory (one instance)", [
        "report jobs and their PDFs",
        "rate-limit counters, LLM quota",
        "MCP sessions, DigiLocker states",
        "a restart ends them all",
    ], "store"),
    ("corpus", "data", "Report data files", [
        "data/report: report lexicon,",
        "corpus organ aggregate",
        "data/tuberculosis: TB lexicon",
        "data/test-reports: synthetic test",
        "reports, used by the tests",
    ], "store"),
    ("files", "data", "Model and evaluation files", [
        "ml/artifacts/imaging/<slug>/model.torchscript",
        "(Git LFS) and torch-meta.json (threshold)",
        "data/imaging-test/<slug>/metrics.json",
        "metrics-summary.json decides what is served:",
        "5 of the 12 imaging diseases are served",
    ], "store"),
    ("ayuidx", "data", "Ayurveda book index", [
        "data/corpus-index/ayurveda",
        "80 books, 69,298 passages",
        "with 384-dimension vectors",
        "tracked in the repository",
    ], "store"),
    ("pg", "data", "PostgreSQL via Prisma 6", [
        "49 models, 36 migrations",
        "USE_PRODUCTION_DB=0: dev database",
        "1: users database (Neon)",
        "2: Ayurveda books database",
    ], "store"),
    # ext
    ("hosting", "ext", "Hosting config in the repository", [
        "render.yaml: Render services for the API and helpers",
        "frontend/vercel.json: the frontend on Vercel",
        "docker-compose.yml: postgres, api, frontend,",
        "disease-ml, imaging-ml (no build target: gets the trainer stage)",
        "config files only; not a claim about what is live",
    ], "ext"),
    ("sidecar", "ext", "Imaging sidecar (ml/serve_imaging/app.py)", [
        "Flask + TorchScript, port 8091 (CPU PyTorch in its Dockerfile)",
        "serves only rows metrics-summary.json marks servable:",
        "bone-fracture, brain-tumor, breast-cancer, lung-cancer, skin-cancer",
        "answers a model score (not a probability) and the file's SHA-256",
        "otherwise 503 with the reason (no stand-in model)",
    ], "ext"),
    ("llmprov", "ext", "Language-model APIs", [
        "Anthropic (Claude Haiku), Groq, Google Gemini",
        "OpenAI and OpenRouter: later chat fallbacks",
        "RAG embeddings: Gemini or OpenAI (or local)",
        "used only when a key is set (see .env.example)",
        "LLM_DISABLED=1 turns every call off",
    ], "ext"),
    ("payprov", "ext", "Payment providers", [
        "Stripe, Razorpay",
        "used only in test or live",
        "mode with their keys",
        "signed webhooks",
    ], "ext"),
    ("idprov", "ext", "Identity providers", [
        "Google: ID token checked",
        "against GOOGLE_CLIENT_ID",
        "DigiLocker: a doctor's",
        "degree document check",
    ], "ext"),
]

# Explicit x and width for lanes that are not spread evenly. The data lane
# leaves gaps (corridors) under diseases, llm and payid, so the arrows that go
# on to the bottom lane pass between the boxes instead of behind them.
SPANS = {
    "mcpc": (40, 860), "browser": (920, 1140),
    "stdio": (40, 600), "http": (660, 860), "proxy": (1540, 520),
    "memory": (40, 260), "corpus": (320, 300), "files": (880, 380), "ayuidx": (1300, 280), "pg": (1600, 300),
    "hosting": (40, 600), "sidecar": (660, 480), "llmprov": (1160, 400),
    "payprov": (1580, 220), "idprov": (1820, 240),
}

# Edges: from, to, label, kind (flow | ext)
EDGES = [
    ("mcpc", "stdio", "stdio", "flow"),
    ("mcpc", "http", "POST /mcp + key", "flow"),
    ("browser", "http", "consult WebSocket", "flow"),
    ("browser", "proxy", "fetch /api/*", "flow"),
    ("proxy", "http", "", "flow"),
    ("stdio", "mcptools", "", "flow"),
    ("http", "reportapi", "", "flow"), ("http", "mcptools", "/mcp", "flow"), ("http", "hubapi", "", "flow"),
    ("http", "chatapi", "", "flow"), ("http", "evidenceapi", "", "flow"), ("http", "journalapi", "", "flow"),
    ("http", "platformapi", "", "flow"),
    ("reportapi", "jobs", "PDF", "flow"),
    ("reportapi", "analyzer", "text, CSV, XLSX", "flow"),
    ("jobs", "analyzer", "", "flow"),
    ("analyzer", "care", "", "flow"),
    ("mcptools", "analyzer", "", "flow"), ("mcptools", "care", "", "flow"), ("mcptools", "llm", "", "flow"),
    ("hubapi", "care", "", "flow"), ("hubapi", "diseases", "predict", "flow"),
    ("chatapi", "safety", "red flags first", "flow"), ("chatapi", "llm", "", "flow"),
    ("evidenceapi", "ayu", "", "flow"),
    ("journalapi", "prisma", "", "flow"),
    ("platformapi", "prisma", "", "flow"), ("platformapi", "payid", "", "flow"),
    ("jobs", "memory", "", "flow"),
    ("analyzer", "corpus", "lexicons", "flow"),
    ("diseases", "files", "reads the summary", "flow"),
    ("prisma", "pg", "", "flow"),
    ("ayu", "ayuidx", "first", "flow"),
    ("ayu", "pg", "fallback (readAyuDb)", "flow"),
    ("diseases", "sidecar", "POST /v1/imaging/<slug>/predict", "ext"),
    ("sidecar", "files", "loads servable models", "ext"),
    ("llm", "llmprov", "", "ext"),
    ("payid", "payprov", "", "ext"),
    ("payid", "idprov", "", "ext"),
]

# Known limits, each from the file named at the end of the line.
LIMITS = [
    "Report jobs, rate limits, the LLM quota and MCP sessions live in one process's memory: a restart ends them, "
    "and a second instance would need a shared store (src/report/reportJobs.ts, src/llm/quota.ts).",
    "Accepted trade-off: the report routes take a PDF of any size, and a waiting upload is held in memory with no cap "
    "on how many wait or their total size (src/report/reportJobs.ts; FINDINGS BE-106).",
    "OCR (tesseract.js) refuses a scan whose lab-value lines read below a confidence of 75; scans above that floor "
    "still had some misread values in the 45 synthetic test scans it was set on (src/report/ocr.ts).",
    "Imaging: 5 of the 12 imaging diseases have a served model (data/imaging-test/metrics-summary.json). Not served: "
    "cataract and glaucoma (below the shortcut bar), diabetic-retinopathy (not scored),",
    "pneumonia and tuberculosis (older models failed the leakage check; retraining deferred), alzheimers (withdrawn), "
    "covid-19 (no model) "
    "(CHANGELOG.md Phase 4c).",
    "Each served model is measured on a hold-out from its own dataset; the bone-fracture and lung-cancer data each come "
    "from one hospital (docs/model-cards).",
    "The report analyzer is tested on synthetic test reports (data/test-reports). Results are for education, "
    "not a diagnosis.",
]

# --- layout -----------------------------------------------------------------
TOP = 96
LEFT = 40
GAP = 20
LANE_GAP = 56
LINE_STEP = 16
NODE_PAD_TOP = 16     # space above the boxes for the lane label
LANE_PAD_BOTTOM = 12

LANE_INDEX = {lid: i for i, (lid, _) in enumerate(LANES)}
NODE_BY_ID = {n[0]: n for n in NODES}


def node_h(lines):
    return 42 + LINE_STEP * (len(lines) - 1) + 16


def text_w(s, size, bold=False):
    """A rough width estimate for a sans-serif font, enough to catch overflow."""
    narrow = set("iljtfr.,:;'|!()[]/ 1I")
    wide = set("mwMW@%")
    total = 0.0
    for ch in s:
        if ch in narrow:
            k = 0.30
        elif ch in wide:
            k = 0.82
        elif ch.isupper():
            k = 0.66
        elif ch.isdigit():
            k = 0.55
        else:
            k = 0.53
        total += k
    return total * size * (1.07 if bold else 1.0)


def layout():
    lane_y, lane_h, lane_nh = {}, {}, {}
    y = TOP
    for lid, _ in LANES:
        members = [n for n in NODES if n[1] == lid]
        nh = max(node_h(n[3]) for n in members)
        lane_y[lid] = y
        lane_nh[lid] = nh
        lane_h[lid] = NODE_PAD_TOP + nh + LANE_PAD_BOTTOM
        y += lane_h[lid] + LANE_GAP
    pos = {}
    for lid, _ in LANES:
        members = [n for n in NODES if n[1] == lid]
        nh = lane_nh[lid]
        ny = lane_y[lid] + NODE_PAD_TOP
        even = [n for n in members if n[0] not in SPANS]
        if even:
            avail = W - 2 * LEFT
            bw = (avail - GAP * (len(even) - 1)) / len(even)
            x = LEFT
            for node in even:
                pos[node[0]] = (x, ny, bw, nh)
                x += bw + GAP
        for node in members:
            if node[0] in SPANS:
                sx, sw = SPANS[node[0]]
                pos[node[0]] = (sx, ny, sw, nh)
    return lane_y, lane_h, pos, y


def edge_geometry(pos):
    """Pick a port on each box side, so arrows that share a side do not start at one point."""
    sides = {}  # (node, side) -> list of (edge index, other centre x)
    for i, (a, b, _label, _kind) in enumerate(EDGES):
        la, lb = LANE_INDEX[NODE_BY_ID[a][1]], LANE_INDEX[NODE_BY_ID[b][1]]
        if la == lb:
            continue
        ax, _, aw, _ = pos[a]
        bx, _, bw, _ = pos[b]
        a_side, b_side = ("bottom", "top") if lb > la else ("top", "bottom")
        sides.setdefault((a, a_side), []).append((i, bx + bw / 2))
        sides.setdefault((b, b_side), []).append((i, ax + aw / 2))
    ports = {}
    for (nid, side), items in sides.items():
        x, _, w, _ = pos[nid]
        items.sort(key=lambda t: t[1])
        n = len(items)
        step = min(w * 0.7 / max(n - 1, 1), 64)
        for k, (i, _) in enumerate(items):
            ports[(i, nid)] = x + w / 2 + (k - (n - 1) / 2) * step
    return ports


def text_lines(x, y, title, lines, bw, warn):
    if text_w(title, 13.5, True) > bw - 16:
        warn.append(f"title too wide for its box ({bw:.0f}px): {title}")
    out = [f'<text x="{x + bw / 2:.1f}" y="{y + 22:.1f}" text-anchor="middle" font-size="13.5" '
           f'font-weight="700" fill="{INK}">{escape(title)}</text>']
    ly = y + 42
    for ln in lines:
        if text_w(ln, 11.5) > bw - 16:
            warn.append(f"line too wide for its box ({bw:.0f}px): {ln}")
        out.append(f'<text x="{x + bw / 2:.1f}" y="{ly:.1f}" text-anchor="middle" font-size="11.5" '
                   f'fill="{MUTED}">{escape(ln)}</text>')
        ly += LINE_STEP
    return "\n".join(out)


def node_svg(node, pos, highlight, warn):
    nid, _lane, title, lines, kind = node
    x, y, bw, nh = pos[nid]
    hl = nid in highlight
    stroke = HISTROKE if hl else ("#7a8a99" if kind != "ext" else EXT)
    fill = HILITE if hl else ("#ffffff" if kind == "box" else (STORE if kind == "store" else EXTFILL))
    dash = ' stroke-dasharray="7,5"' if kind == "ext" else ""
    sw = 2.6 if hl else 1.4
    if kind == "store":
        ry = 9
        body = (f'<path d="M{x:.1f},{y + ry:.1f} a{bw / 2:.1f},{ry} 0 0 1 {bw:.1f},0 v{nh - 2 * ry:.1f} '
                f'a{bw / 2:.1f},{ry} 0 0 1 -{bw:.1f},0 z" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"/>'
                f'<ellipse cx="{x + bw / 2:.1f}" cy="{y + ry:.1f}" rx="{bw / 2:.1f}" ry="{ry}" fill="{fill}" '
                f'stroke="{stroke}" stroke-width="{sw}"/>')
        return body + text_lines(x, y + 8, title, lines, bw, warn)
    rect = (f'<rect x="{x:.1f}" y="{y:.1f}" width="{bw:.1f}" height="{nh:.1f}" rx="12" fill="{fill}" '
            f'stroke="{stroke}" stroke-width="{sw}"{dash}/>')
    badge = ""
    if hl:
        badge = (f'<text x="{x + bw - 10:.1f}" y="{y + 16:.1f}" text-anchor="end" font-size="10.5" '
                 f'font-weight="700" fill="{HISTROKE}">NEW OR CHANGED</text>')
    return rect + badge + text_lines(x, y, title, lines, bw, warn)


def label_svg(lx, ly, label, color):
    w = text_w(label, 10.5) + 10
    return (f'<rect x="{lx - w / 2:.1f}" y="{ly - 11:.1f}" width="{w:.1f}" height="15" rx="4" fill="{BG}" opacity="0.95"/>'
            f'<text x="{lx:.1f}" y="{ly:.1f}" text-anchor="middle" font-size="10.5" fill="{color}">{escape(label)}</text>')


def edge_svg(i, e, pos, ports, lane_y, warn):
    a, b, label, kind = e
    ax, ay, aw, ah = pos[a]
    bx, by, bw, bh = pos[b]
    la, lb = LANE_INDEX[NODE_BY_ID[a][1]], LANE_INDEX[NODE_BY_ID[b][1]]
    color = FLOW if kind == "flow" else EXT
    dash = "" if kind == "flow" else ' stroke-dasharray="6,5"'
    if la == lb:
        # Same lane: a straight arrow between the facing sides.
        yy = ay + ah / 2
        if bx > ax:
            x1, x2 = ax + aw, bx
        else:
            x1, x2 = ax, bx + bw
        path = f"M{x1:.1f},{yy:.1f} L{x2:.1f},{yy:.1f}"
        lx, ly = (x1 + x2) / 2, yy - 6
    elif lb > la:
        x1, y1 = ports[(i, a)], ay + ah
        x2, y2 = ports[(i, b)], by
        if lb == la + 1:
            my = (y1 + y2) / 2
            path = f"M{x1:.1f},{y1:.1f} C{x1:.1f},{my:.1f} {x2:.1f},{my:.1f} {x2:.1f},{y2:.1f}"
            lx, ly = (x1 + x2) / 2, my - 4
        else:
            # Skips a lane: straight down a corridor, then bends in the gap above the target lane.
            ym = lane_y[NODE_BY_ID[b][1]] - LANE_GAP / 2
            for nid, (nx, ny, nw, nh) in pos.items():
                lane = LANE_INDEX[NODE_BY_ID[nid][1]]
                if la < lane < lb and nx - 6 <= x1 <= nx + nw + 6:
                    warn.append(f"arrow {a} -> {b} at x={x1:.0f} crosses the box {nid}")
            cy = (ym + y2) / 2
            path = f"M{x1:.1f},{y1:.1f} L{x1:.1f},{ym:.1f} C{x1:.1f},{cy:.1f} {x2:.1f},{cy:.1f} {x2:.1f},{y2:.1f}"
            lx, ly = (x1 + x2) / 2, ym - 2
    else:
        if la != lb + 1:
            warn.append(f"arrow {a} -> {b} goes up more than one lane; not routed")
        x1, y1 = ports[(i, a)], ay
        x2, y2 = ports[(i, b)], by + bh
        my = (y1 + y2) / 2
        path = f"M{x1:.1f},{y1:.1f} C{x1:.1f},{my:.1f} {x2:.1f},{my:.1f} {x2:.1f},{y2:.1f}"
        lx, ly = (x1 + x2) / 2, my + 4
    out = (f'<path d="{path}" fill="none" stroke="{color}" stroke-width="1.6" '
           f'marker-end="url(#arrow-{kind})"{dash} opacity="0.9"/>')
    return out, ((lx, ly, label, color) if label else None)


def render(highlight=()):
    warn = []
    lane_y, lane_h, pos, lanes_end = layout()
    ports = edge_geometry(pos)
    limits_h = 46 + 18 * len(LIMITS)
    bottom_y = lanes_end + 4
    H = int(bottom_y + max(limits_h, 128) + 56)
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" '
        f'font-family="{FONT}" role="img" aria-labelledby="arch-title arch-desc">',
        f'<title id="arch-title">{escape(TITLE)}</title>',
        '<desc id="arch-desc">Clients reach one Node HTTP server through the Next proxy or over MCP; '
        'API modules call the report analyzer, care plan, disease predictors, chat safety, the LLM chain and '
        'payments, and Ayurveda book passages come from a tracked local index before the database; '
        'state lives in PostgreSQL, process memory and tracked model and book files; the imaging sidecar and '
        'outside services sit at the bottom.</desc>',
        f'<defs><marker id="arrow-flow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" '
        f'orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{FLOW}"/></marker>'
        f'<marker id="arrow-ext" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" '
        f'orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{EXT}"/></marker></defs>',
        f'<rect width="{W}" height="{H}" fill="{BG}"/>',
        f'<text x="{LEFT}" y="40" font-size="22" font-weight="700" fill="{INK}">{escape(TITLE)}</text>',
        f'<text x="{LEFT}" y="64" font-size="12.5" fill="{MUTED}">{escape(SUBTITLE)}</text>',
    ]
    for lid, _label in LANES:
        y = lane_y[lid]
        parts.append(f'<rect x="{LEFT - 14}" y="{y - 8}" width="{W - 2 * LEFT + 28}" height="{lane_h[lid] + 8}" '
                     f'rx="14" fill="#ffffff" opacity="0.45" stroke="#d7dee6"/>')
    labels = []
    for i, e in enumerate(EDGES):
        svg, lab = edge_svg(i, e, pos, ports, lane_y, warn)
        parts.append(svg)
        if lab:
            labels.append(lab)
    hl = set(highlight)
    for n in NODES:
        parts.append(node_svg(n, pos, hl, warn))
    # Lane labels go over the arrows, on a solid backing so a crossing arrow does not run through them.
    for lid, label in LANES:
        text = label.upper()
        lw = text_w(text, 11.5, True) + 0.6 * len(text) + 10
        parts.append(f'<rect x="{LEFT - 7}" y="{lane_y[lid] - 7}" width="{lw:.1f}" height="16" rx="4" fill="#f8f9fb"/>')
        parts.append(f'<text x="{LEFT - 2}" y="{lane_y[lid] + 5}" font-size="11.5" font-weight="700" fill="{MUTED}" '
                     f'letter-spacing="0.6">{escape(text)}</text>')
    for lx, ly, label, color in labels:
        parts.append(label_svg(lx, ly, label, color))
    # legend
    ly = bottom_y
    parts.append(f'<rect x="{LEFT}" y="{ly}" width="560" height="128" rx="10" fill="#ffffff" stroke="#d7dee6"/>')
    parts.append(f'<text x="{LEFT + 14}" y="{ly + 22}" font-size="12.5" font-weight="700" fill="{INK}">Legend</text>')
    parts.append(f'<line x1="{LEFT + 14}" y1="{ly + 42}" x2="{LEFT + 54}" y2="{ly + 42}" stroke="{FLOW}" stroke-width="2" '
                 f'marker-end="url(#arrow-flow)"/><text x="{LEFT + 64}" y="{ly + 46}" font-size="11.5" fill="{INK}">'
                 f'request or data flow inside code this repository owns</text>')
    parts.append(f'<line x1="{LEFT + 14}" y1="{ly + 64}" x2="{LEFT + 54}" y2="{ly + 64}" stroke="{EXT}" stroke-width="2" '
                 f'stroke-dasharray="6,5" marker-end="url(#arrow-ext)"/><text x="{LEFT + 64}" y="{ly + 68}" '
                 f'font-size="11.5" fill="{INK}">call to a separate process or an outside service</text>')
    parts.append(f'<rect x="{LEFT + 14}" y="{ly + 78}" width="40" height="14" rx="4" fill="{STORE}" stroke="#7a8a99"/>'
                 f'<text x="{LEFT + 64}" y="{ly + 89}" font-size="11.5" fill="{INK}">state (cylinders)</text>')
    parts.append(f'<rect x="{LEFT + 14}" y="{ly + 100}" width="40" height="14" rx="4" fill="{HILITE}" stroke="{HISTROKE}" '
                 f'stroke-width="2"/><text x="{LEFT + 64}" y="{ly + 111}" font-size="11.5" fill="{INK}">'
                 f'highlighted = new or changed in the step being shown (none in this picture)</text>'
                 if not hl else
                 f'<rect x="{LEFT + 14}" y="{ly + 100}" width="40" height="14" rx="4" fill="{HILITE}" stroke="{HISTROKE}" '
                 f'stroke-width="2"/><text x="{LEFT + 64}" y="{ly + 111}" font-size="11.5" fill="{INK}">'
                 f'highlighted = new or changed in the step being shown</text>')
    # known limits
    kx = LEFT + 580
    kw = W - LEFT - kx
    parts.append(f'<rect x="{kx}" y="{ly}" width="{kw}" height="{limits_h}" rx="10" fill="#ffffff" stroke="{EXT}"/>')
    parts.append(f'<text x="{kx + 14}" y="{ly + 22}" font-size="12.5" font-weight="700" fill="{INK}">'
                 f'Known limits (each from the file named)</text>')
    for k, item in enumerate(LIMITS):
        if text_w(item, 11) > kw - 28:
            warn.append(f"limit line too wide ({kw}px): {item[:60]}")
        parts.append(f'<text x="{kx + 14}" y="{ly + 44 + 18 * k}" font-size="11" fill="{INK}">{escape(item)}</text>')
    parts.append(f'<text x="{LEFT}" y="{H - 18}" font-size="11" fill="{MUTED}">Drawn by docs/architecture/render_arch.py '
                 f'from the node and edge lists in that file: python docs/architecture/render_arch.py '
                 f'docs/architecture/final.svg</text>')
    parts.append("</svg>")
    return "\n".join(parts) + "\n", warn


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(2)
    out = sys.argv[1]
    hl = []
    if "--highlight" in sys.argv:
        hl = sys.argv[sys.argv.index("--highlight") + 1].split(",")
    svg, warnings = render(hl)
    with open(out, "w", encoding="utf-8", newline="\n") as f:
        f.write(svg)
    for w in warnings:
        print(f"warning: {w}", file=sys.stderr)
    print(f"wrote {out} ({len(svg.encode('utf-8'))} bytes), highlight={hl}, warnings={len(warnings)}")
    if warnings and "--strict" in sys.argv:
        sys.exit(1)
