#!/usr/bin/env python3
"""
Generate the platform-completion tracker PDF.

  python scripts/generate-platform-tracker.py
  -> docs/platform-completion-tracker.pdf

Edit STATUS below and re-run to refresh the tracker as work progresses.
"""
from datetime import date
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, HRFlowable,
)

OUT = Path(__file__).resolve().parents[1] / "docs" / "platform-completion-tracker.pdf"

GREEN = colors.HexColor("#2f6b4b")
AMBER = colors.HexColor("#b8862f")
RED = colors.HexColor("#c2613f")
INK = colors.HexColor("#23221f")
MUT = colors.HexColor("#6c6a63")
LINE = colors.HexColor("#dcdad3")
PANEL = colors.HexColor("#f4f3ef")

# id, name, status, what it delivers
STATUS = [
    ("W0", "Prisma schema + migration", "Done",
     "Notification model; Consultation.notes/closedAt; PlatformUser.availability/notifPrefs; "
     "PlatformTip status/currency/gateway ids. Pushed to Neon Postgres."),
    ("W1", "Real-time chat (Socket.io) + emojis", "Done",
     "JWT-authed socket, per-consultation rooms, live message/typing/presence, REST broadcast + "
     "notification, optimistic send + dedupe, 4s polling fallback. Doctor/patient emoji avatars + picker."),
    ("W2", "Real dashboard / earnings + profile edit", "Done",
     "GET /dashboard + GET /earnings aggregates wired into every stat card (doctor + patient); "
     "dashboard secondary cards now read real board posts + tips (demo arrays deleted). Doctor "
     "profile inline edit form -> PUT /profile; credentials card reads real DigiLocker verifications "
     "and the upload action starts DigiLocker."),
    ("W3", "Consultation lifecycle (close / notes / rate)", "Done",
     "Close button -> POST /consultations/:id/close; doctor notes textarea -> PUT notes; share-report "
     "posts the latest analyzed report into chat; 10-point rating form on close -> /ratings/doctor|patient; "
     "sidebar shows real participant details (conditions/blood group/age or specialty/hospital)."),
    ("W4", "Settings save", "Done",
     "GET/PUT /settings wired: controlled name/email, availability dropdown, notification-pref toggles; "
     "no mock defaults, real save toast."),
    ("W5", "Notifications system", "Done",
     "GET /notifications + POST /notifications/read; live emit (socket); bell dropdown + unread "
     "badge + click-to-open wired in the topbar."),
    ("W6", "Razorpay payments", "Done",
     "src/api/razorpay.ts (REST order + HMAC verify + webhook); POST /tips/order + /tips/verify; "
     "simulated fallback when keys absent; frontend loads Checkout in the tip modal and verifies."),
    ("W7", "Search / filter + role view", "Done",
     "Doctors panel: search box (name/specialty/hospital), specialty dropdown filter, per-doctor "
     "availability dot + verified badge; patient list search."),
    ("W8", "Automation + verify", "Done",
     "Dependency-free Socket.IO handshake smoke added to scripts/full-flow-check.mjs (good token "
     "connects, bad token rejected); npm run verify:flow green."),
]

STATUS_COLOR = {"Done": GREEN, "In progress": AMBER, "Pending": RED}


def main() -> None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    styles = getSampleStyleSheet()
    h1 = ParagraphStyle("h1", parent=styles["Title"], textColor=INK, fontSize=20, spaceAfter=2)
    sub = ParagraphStyle("sub", parent=styles["Normal"], textColor=MUT, fontSize=10, spaceAfter=10)
    h2 = ParagraphStyle("h2", parent=styles["Heading2"], textColor=INK, fontSize=13, spaceBefore=12, spaceAfter=4)
    body = ParagraphStyle("body", parent=styles["Normal"], textColor=INK, fontSize=10, leading=14)
    small = ParagraphStyle("small", parent=styles["Normal"], textColor=MUT, fontSize=9, leading=12)
    cell = ParagraphStyle("cell", parent=styles["Normal"], textColor=INK, fontSize=9, leading=12)

    done = sum(1 for s in STATUS if s[2] == "Done")
    story = []

    story.append(Paragraph("Doctor &amp; Patient Platform — Completion Tracker", h1))
    story.append(Paragraph(
        f"Generated {date.today().isoformat()} &nbsp;·&nbsp; {done}/{len(STATUS)} workstreams complete "
        f"&nbsp;·&nbsp; scope: finish everything + real Razorpay payments", sub))
    story.append(HRFlowable(width="100%", color=LINE, spaceAfter=8))

    story.append(Paragraph("Context", h2))
    story.append(Paragraph(
        "An audit of the doctor/patient platform showed the foundation works (auth/2FA, disease "
        "board, lists, tips, consultation start/send/respond, ratings + DigiLocker endpoints) but "
        "many surfaces were demo/stub: chat had no live updates, dashboard/earnings were hardcoded, "
        "profile edit was a toast, settings/notifications had no backend, and tips had no gateway. "
        "This tracker follows the work to make every panel genuinely functional.", body))

    story.append(Paragraph("Decisions", h2))
    story.append(Paragraph(
        "&bull; Finish <b>everything</b> (all 8 workstreams).<br/>"
        "&bull; <b>Real payment gateway</b> — Razorpay (INR), gated on keys with a simulated fallback "
        "for dev.<br/>"
        "&bull; Real-time via <b>Socket.io</b> (optional Redis adapter), Postgres/Prisma, emoji "
        "avatars + picker.", body))

    story.append(Paragraph("Workstream status", h2))
    rows = [[Paragraph("<b>ID</b>", cell), Paragraph("<b>Workstream</b>", cell),
             Paragraph("<b>Status</b>", cell), Paragraph("<b>Delivers</b>", cell)]]
    for wid, name, st, detail in STATUS:
        rows.append([
            Paragraph(wid, cell),
            Paragraph(f"<b>{name}</b>", cell),
            Paragraph(f'<font color="#ffffff"><b> {st} </b></font>', cell),
            Paragraph(detail, cell),
        ])
    tbl = Table(rows, colWidths=[12 * mm, 46 * mm, 24 * mm, 88 * mm], repeatRows=1)
    style = [
        ("BACKGROUND", (0, 0), (-1, 0), PANEL),
        ("GRID", (0, 0), (-1, -1), 0.4, LINE),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
    ]
    for i, (_, _, st, _) in enumerate(STATUS, start=1):
        style.append(("BACKGROUND", (2, i), (2, i), STATUS_COLOR[st]))
    tbl.setStyle(TableStyle(style))
    story.append(tbl)

    story.append(Paragraph("Verification", h2))
    story.append(Paragraph(
        "&bull; Backend + frontend <b>typecheck clean</b> (tsc --noEmit, exit 0).<br/>"
        "&bull; Schema <b>migrated</b> to Neon Postgres (db push in sync).<br/>"
        "&bull; <b>npm run verify:flow</b> runs typecheck + deterministic tests + next build + route "
        "smoke; with --backend it also runs the REST e2e and the new Socket.IO handshake smoke.", body))

    story.append(Paragraph("Operating notes", h2))
    story.append(Paragraph(
        "&bull; All 8 workstreams complete — every platform panel is now backed by a real endpoint; "
        "no demo arrays remain in PlatformApp.<br/>"
        "&bull; <b>Razorpay</b>: set RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET / NEXT_PUBLIC_RAZORPAY_KEY_ID "
        "(+ RAZORPAY_WEBHOOK_SECRET) for real money; without them tips run in clearly-labelled "
        "simulated mode.<br/>"
        "&bull; <b>Realtime</b>: set REDIS_URL to attach the Socket.io Redis adapter for multi-instance "
        "deploys; in-memory otherwise.", body))

    story.append(Spacer(1, 10))
    story.append(Paragraph(
        "Educational demo. Re-run scripts/generate-platform-tracker.py to refresh this tracker.", small))

    SimpleDocTemplate(
        str(OUT), pagesize=A4,
        leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm, bottomMargin=16 * mm,
        title="Platform Completion Tracker",
    ).build(story)
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
