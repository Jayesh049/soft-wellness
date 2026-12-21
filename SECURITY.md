# Security policy

Soft Wellness is a health education app: a Next.js frontend, a Node API with an MCP server, PostgreSQL, and a Python sidecar that serves imaging models. It is a portfolio project. It does not diagnose, it is not a medical device, and it has no legal or regulatory approval.

This page says how to report a problem, which code is supported, which controls are in place, and what only the owner can do. The full threat model is in [THREAT_MODEL.md](THREAT_MODEL.md). The history of the hardening work is in [docs/security-hardening.md](docs/security-hardening.md). Every defect found so far, open or fixed, is in [docs/hardening/FINDINGS.md](docs/hardening/FINDINGS.md).

## Reporting a vulnerability

Please report privately. Do not open a public issue, pull request or discussion about a vulnerability.

1. Open the repository on GitHub, go to the Security tab and choose "Report a vulnerability". This opens a private security advisory that only the maintainers can see.
2. If that button is not shown, private reporting is not switched on yet. Open a public issue titled "Security contact request" with no details at all, and wait for a private channel.

Please include:

| Item | Example |
|---|---|
| What is affected | a route such as `POST /api/report/jobs`, a file, or a page |
| The commit you tested | the output of `git rev-parse HEAD` |
| How to reproduce it | the requests or steps, as short as possible |
| What an attacker gains | for example another user's data, a paid invoice without payment, or a crash |

Rules for testing:

- Test against your own local copy, started with `USE_PRODUCTION_DB=0` and a local database. Do not test against any deployed site.
- Never use real patient data. Use the synthetic reports in `data/test-reports/`.
- Do not read, change or delete data that belongs to someone else.
- Do not send spam, phishing or load tests to anyone.

There is no bug bounty and no promised response time. This is a small portfolio project. A confirmed report is recorded as a row in `docs/hardening/FINDINGS.md`, like every other finding.

## Supported branch

**Public copy update, 21 December 2026.** This repository uses `main` as its default branch. Check the commit SHA when reporting a problem. The original support table below describes the source project at its review date. It does not establish current support for any hosted deployment or a new support commitment for this copy.

### Historical support table

| Branch or deployment | Status |
|---|---|
| `ui-redesign` | Supported. All of the hardening on this page lives here. Security fixes land here first. GitHub's copy of this branch stops at commit 34fbaac7 (see the next row). |
| `main` | Not supported. This checkout's record of its pushes (the reflog of `origin/main` and `origin/ui-redesign`) shows both branches pushed to GitHub on 2026-10-19 at commit 34fbaac7. That commit holds Phases 1 to 5b, including the report jobs, the report UI work up to 2026-10-18, the Phase 6a docs and the `docs/career` files. It does not hold the later local commits: the Nutrition work, the combined gate fixes, the frontend lint (3e59148b), the five journeys (14c57f03), the zod 4 and Next 16.4.2 upgrades (bf97f25e) and the Phase 6b review fixes. The local `main` branch is older still (04c5baa1). |
| `master` | Not supported. It holds none of the hardening commits (Phase 1 onwards), so the controls below are missing there. |
| Older deployments (the Render API and the Vercel frontend) | Not supported. They run whatever commit was last deployed. FINDINGS asks the owner to take the old Render deployment offline. |

## Security controls in place

Each control names the code that implements it, the tests that check it, and the FINDINGS rows behind it.

### Sessions, refresh rotation and CSRF

- The browser holds two httpOnly cookies set by the API: `sw_session`, a 15-minute access token, and `sw_refresh`, a 30-day refresh token scoped to `/api/platform/auth`. Page script can read neither. A third cookie, `sw_exp`, holds only the expiry time.
- Access tokens are HS256 only, with issuer, audience and a token type pinned on every check, so a pending 2FA token or a socket ticket can never stand in for a session.
- Refresh tokens are random, stored only as a SHA-256 hash, and rotate on every use. A rotated token that comes back more than 10 seconds later ends the whole family. Within 10 seconds it is a second tab, which gets `409 rotated`.
- Logout revokes the device's refresh family. "Sign out everywhere", a password change and a 2FA change bump `tokenVersion` and close the user's live sockets.
- Every POST, PUT, PATCH or DELETE request to `/api` from a browser must come from an allowed origin or this host, or it gets `403 csrf`. This holds without a cookie too, which stops login CSRF.

### Two-factor and Google sign-in

- TOTP seeds are encrypted at rest with AES-256-GCM (`TOTP_ENCRYPTION_KEY`). A code works once, the pending 2FA token works once, and the sixth wrong code in 15 minutes gets `429`.
- Turning 2FA on or off needs the password and a code. Changing the password needs the current one, or a sign-in in the last 10 minutes for Google-linked accounts.
- The step that asks for the 2FA code returns only id, name, email and role, never the health profile.
- Google ID tokens are verified against `GOOGLE_CLIENT_ID`. An unverified Google email is refused (`403 EMAIL_NOT_VERIFIED`), Google never links itself to an existing password account (`409 LINK_REQUIRES_PASSWORD`), and a second Google identity with the same email is refused (`409 GOOGLE_ACCOUNT_MISMATCH`).
- The redirect after sign-in accepts only paths on this site, checked after normalising dot segments.

### Rate limits and spend control

- The per-account sign-in limits count failures only: 10 in 15 minutes per account and address, and a ceiling of 100 in 15 minutes per account from any address. A correct sign-in clears the count for that account and address. This makes a lockout harder, but it does not prevent one: 100 wrong passwords from several addresses block the account for up to 15 minutes, and behind the Next proxy, where anonymous callers share one address (OPS-17), 10 are enough (`src/api/doctorPlatformApi.ts`).
- A separate per-address limit counts every request, successes included: 50 in 15 minutes per client address, shared by sign-up, sign-in, Google sign-in and the 2FA code step (`authAddressLimiter` in `src/api/doctorPlatformApi.ts`). Behind the Next proxy every anonymous caller has the same address, so 50 such requests from all users together block sign-in and sign-up for everyone for up to 15 minutes (BE-115, open).
- Per-minute limits on prediction (60), uploads (20), chat (20), RAG (30), payments (10 per user) and the marketplace routes listed in BE-84. Most have a `RATE_*_PER_MINUTE` override in `.env.example`. Over the limit a route answers `429` with `Retry-After`.
- Language-model spend: `LLM_DISABLED` switches every model call off, `LLM_USER_DAILY_LIMIT` (default 50) caps each caller and `LLM_GLOBAL_DAILY_LIMIT` (default 2000) caps the process. Every model call has a deadline.
- The client address comes from `X-Forwarded-For` only as far as `TRUST_PROXY` hops allow.
- Known limit: every counter lives in memory in one API process. A restart resets them, and two instances would not share them.

### Body caps and the report-route exception

- JSON bodies are capped at 1 MB and uploads at 10 MB. An oversized declared length gets `413` before a byte is buffered.
- Uploads are checked by content. An image must really be JPEG, PNG or WebP, a PDF must start with `%PDF-` (`415` otherwise), and a workbook must be a real zip or OLE file. Outside the report routes a PDF over 20 pages gets `422`.
- The exception, by the owner's choice in Phase 5b: `POST /api/report/jobs` takes the raw PDF with no size, page or character cap and reads it as a background job. `POST /api/report/analyze` keeps its 10 MB JSON cap but has no page cap. Both still need `%PDF-`, count against the upload rate limit, and share `REPORT_JOB_CONCURRENCY` slots (default 2). A job is visible only to the caller that created it. Chat, the MCP tool and `/api/manual/q4` keep their caps. This is an accepted trade-off: see "Accepted trade-offs" below.

### CORS, security headers and CSP

- One CORS allowlist from `CORS_ORIGINS` covers REST, `/mcp` and Socket.IO, including the WebSocket upgrade. The `*` wildcard has to be written out, never pairs with credentials and never vouches for a write.
- Every API response, 404s included, carries `nosniff`, `X-Frame-Options: DENY`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `Referrer-Policy: no-referrer`, a Permissions-Policy that turns everything off, and HSTS in production.
- The frontend sends `nosniff`, `X-Frame-Options: SAMEORIGIN`, a strict referrer policy, a Permissions-Policy that allows only geolocation for this site and payment for this site and Razorpay, and HSTS in production. Leaflet loads with Subresource Integrity.
- The frontend Content Security Policy is report-only. It is not enforced yet, and it still allows `'unsafe-inline'` and `'unsafe-eval'` for scripts.

### MCP API keys

- `/mcp` over HTTP is closed unless `MCP_API_KEYS` is set (`503`). A client sends its key as a Bearer token. Keys shorter than 16 characters are ignored, and keys are compared in constant time over their SHA-256.
- A browser Origin off the allowlist is refused (`403`). Sessions are bound to the key that opened them, capped at 32 in all and 4 per key, expire after 10 idle minutes, and new sessions are limited per address.
- The corpus ingest and training tools need a key that is also in `MCP_ADMIN_KEYS`. The stdio transport is a local process and keeps full access.

### Payments: sandbox by default, webhooks fail closed

- `PAYMENTS_MODE` is `disabled`, `sandbox`, `test` or `live`. Left unset it is `sandbox` on a development database and `disabled` in production and wherever real patient data may be. `sandbox` and `test` are refused at boot in production and on a production database.
- When payments are off, the browser payment routes answer `503 payments_unavailable`. Nothing is ever marked paid without a provider, except a labelled sandbox test payment outside production.
- The Stripe webhook needs `STRIPE_WEBHOOK_SECRET` in every environment, checks the raw bytes, refuses signatures older than five minutes and handles each event once in the same transaction as its state change.
- A Razorpay payment settles only its own tip, at the amount and currency Razorpay reports, and only when captured. The Razorpay webhook is signed (`RAZORPAY_WEBHOOK_SECRET`).
- Tips are whole rupees from 1 to 5,000 to another doctor. Fees are 0 to 100,000. Test payments are labelled and never counted as money.

### Chat red-flag safety

- A fixed pattern screen in English, Hinglish and Hindi in Devanagari runs before any lookup or model call. A possible emergency (chest pain, stroke signs, severe breathlessness, collapse, unconsciousness or a seizure, heavy bleeding, vomiting or coughing blood, overdose or poisoning, bleeding in pregnancy, self-harm) gets a fixed template with 112, 108 and Tele-MANAS 14416. Nothing is stored and only the category is logged.
- It is a pattern list, not a trained classifier, so phrasing outside the list is missed.
- Chat input is validated: user and assistant roles only, at most 2,000 characters a turn and 10 turns. Uploaded and retrieved text travels in the user turn inside `<context>` blocks, never in the system prompt. Answers render as text, not markup.
- A patient's own history is not sent to the live Wikipedia lookup as a search query.

### Supply chain checks

- CI runs `npm audit --omit=dev --audit-level=high` on both apps and fails on a high or critical production advisory. At Phase 3c the audit reported 0 on both apps (OPS-25).
- Dependabot proposes weekly updates for both apps and the GitHub Actions. `xlsx` comes from the SheetJS CDN and is checked by hand.
- The unused `docker` npm package is gone, `xlsx` is 0.20.3, and `ONNXRUNTIME_NODE_INSTALL=skip` keeps unused native libraries out of installs.
- The imaging sidecar serves a model only when its file and settings hash to the evaluated ones, and it refuses a Git LFS pointer.

### Other controls

- The server refuses to start on an unsafe configuration: a missing, short or placeholder `JWT_SECRET`, the imaging research override in production, malformed origins or URLs, or a payment provider without its webhook secret (`src/config/env.ts`).
- A development process reaches the production database only when `USE_PRODUCTION_DB=1` is given in the shell.
- Every service image runs as a non-root user, with one exception: the `trainer` stage of `Dockerfile.imaging-ml` has no `USER` line and runs as root. The local Compose service `imaging-ml` explicitly selects `server`. The training job remains opt-in under its separate profile. The `server` stage, the real sidecar, runs as the user `imaging`. Every outbound `fetch` has a timeout. Internal error text stays in the server log.

### Where each control lives

| Control | Code | Tests | FINDINGS |
|---|---|---|---|
| Cookie sessions and refresh rotation | `src/api/platformAuth.ts`, `src/api/platformSessions.ts` | `tests/security/test-sessions.ts`, `frontend/e2e/session-cookies.spec.ts` | BE-26, BE-27, BE-32, BE-36, BE-39 |
| CSRF guard | `isCrossSiteWrite` in `src/lib/httpSecurity.ts`, run in `src/mcp/httpServer.ts` | `tests/security/test-sessions.ts` | BE-31, BE-35 |
| Two-factor | `src/api/platform2fa.ts` | `tests/security/test-sessions.ts` | BE-29, BE-34, BE-37, BE-43 |
| Google sign-in | `src/api/platformGoogleAuth.ts` | `tests/security/test-sessions.ts` | BE-28, BE-38, BE-40 |
| Safe redirects | `frontend/lib/safe-redirect.ts` | `tests/security/test-safe-redirect.ts` | BE-30, FE-12 |
| Rate limits and LLM quota | `src/lib/rateLimit.ts`, `src/llm/quota.ts` | `tests/security/test-http-surface.ts`, `tests/security/test-marketplace.ts` | BE-15, BE-18, BE-20, BE-22, BE-84; BE-115 open |
| Body caps and content checks | `src/lib/httpSecurity.ts`, `src/report/pdfText.ts` | `tests/security/test-http-surface.ts` | BE-13, BE-21 |
| Report job routes | `src/api/httpApi.ts`, `src/report/reportJobs.ts` | `tests/test-report-jobs.ts`, `frontend/e2e/report-jobs.spec.ts` | BE-105 to BE-109 |
| CORS and headers | `src/lib/httpSecurity.ts`, `frontend/next.config.js` | `tests/security/test-http-surface.ts`, `frontend/e2e/security-surface.spec.ts` | BE-14, FE-09, FE-30, FE-32, FE-33 |
| MCP keys | `src/mcp/httpServer.ts` | `tests/security/test-http-surface.ts` | BE-12, BE-19, BE-20 |
| Payments | `src/payments/mode.ts`, `src/api/stripe.ts`, `src/api/doctorPlatformApi.ts` | `tests/security/test-payments.ts`, `frontend/e2e/payment-honesty.spec.ts` | BE-45 to BE-50, BE-56, BE-57, BE-60 to BE-63 |
| Chat red-flag safety | `src/safety/redFlags.ts`, `src/api/patientChat.ts` | `tests/security/test-chat-safety.ts`, `frontend/e2e/chat-safety.spec.ts` | BE-51, BE-52, BE-53, BE-73 |
| Supply chain | `.github/workflows/ci.yml`, `.github/dependabot.yml`, `package.json` | CI audit steps | OPS-25, OPS-29 |
| Boot checks | `src/config/env.ts` | `tests/security/test-env.ts` | BE-08, BE-19, BE-24, BE-61 |
| Production database guard | `scripts/load-env-override.mjs` | `tests/test-env-resolution.ts` | OPS-01, OPS-07, OPS-18 |

## Known gaps

These are open on purpose or not fixed yet. THREAT_MODEL.md lists them per component.

| Gap | Status |
|---|---|
| The frontend CSP is report-only and allows inline and eval scripts | open (FE-32; enforcing it is not scheduled, and Phase 6 did not include it) |
| Anonymous callers behind the Next proxy share one address for rate limits and quotas | open (OPS-17, OPS-20) |
| Sign-up tells a caller whether an address already has an account | open (BE-44) |
| Spreadsheet parsing runs on the event loop | open (BE-55) |
| Two API instances could create two invoices for one consultation request | open (BE-77) |
| Refunds are manual | open (BE-78) |
| The sidecar secrets are optional. Local Compose binds imaging to loopback, but the disease service still publishes its port on all interfaces | open, not yet in FINDINGS |
| Failed sign-ins can still block an account for up to 15 minutes (100 from any addresses, or 10 through the shared proxy address) | open, not yet in FINDINGS (BE-22 narrowed it) |
| The per-address sign-in limit (50 requests in 15 minutes, successes included) is shared by every anonymous caller behind the Next proxy, so it can block sign-in and sign-up for everyone for up to 15 minutes | open (BE-115, with OPS-17) |
| Health data stays in the browser's `localStorage` after the tab closes: past reports with their lab values, notes and reminders (when signed out, or when the journal API fails), disease-check history and the profile name | open (FE-68) |

### Accepted trade-offs

- Report uploads (Phase 5b, the owner's choice, BE-105). The job route buffers a PDF of any size in API memory, waiting jobs hold their PDFs with no cap on how many wait, and extraction runs on the API's main thread (BE-106). The Next proxy body cap is lifted for every proxied route, so Next holds each body in memory before the backend's own caps apply (BE-107). The server's request timeout is 30 minutes (`HTTP_REQUEST_TIMEOUT_MS`, BE-108). Jobs live in memory, end on restart and need one API instance (BE-109). The code records this in `src/report/reportJobs.ts` and `frontend/next.config.js`.
- In-memory counters for rate limits, LLM quotas and the MCP session table (one process, reset on restart).
- Patient questions and uploaded report text go to the configured language-model providers when a model answers. `LLM_DISABLED=1` or `PATIENT_CHAT_DISABLE_LLM=1` keeps them local.

## What the owner must do

These steps need the owner's accounts. No secret value appears here or anywhere in the repository docs.

1. Rotate every key that was ever exposed. FINDINGS records that the Gemini, Groq and database credentials appear in git history. Issue new values for `GEMINI_API_KEY`, `GROQ_API_KEY` and every `DATABASE_URL*` credential, and revoke the old ones at the provider. Removing a value from the files does not help: anyone with a clone still has it. Treat any other key that was ever committed the same way.
2. Take the old Render deployment offline. Redeploy only after steps 1 and 3.
3. Set production secrets only in the host's secret store: `JWT_SECRET` (32 or more random characters), `TOTP_ENCRYPTION_KEY`, `CORS_ORIGINS`, `TRUST_PROXY` (see OPS-20), `IMAGING_ML_SECRET` with the sidecar on a private network, and `MCP_API_KEYS` only if MCP over HTTP is needed. Leave `PAYMENTS_MODE=disabled` until live keys and the webhook secret of each provider in use are in place. Never set `IMAGING_SERVE_UNVALIDATED`.
4. Run `prisma migrate deploy` for the three payment migrations named in FINDINGS. Read `20261004120000_consultation_requested_at` first, because it voids unpaid invoices, and expire any open Stripe Checkout pages of the invoices it voids (BE-78).
5. Run `scripts/report-unverified-payments.ts` against production. It only reads. Decide what to do with any legacy rows it lists.
6. Check production for the seeded doctor accounts on the `softwellness.test` domain (OPS-02) and for the 16 throwaway test accounts created on 2026-10-03 (OPS-18), and delete or reset them.
7. Before DigiLocker is offered, set `DIGILOCKER_REDIRECT_URI` to the frontend's `/api/platform/doctors/digilocker/callback` and register the same URI with DigiLocker.
8. Decide whether to remove the real lab reports and the patients' names from git history and from GitHub. Commit 518f0779 stopped tracking two of the reports. A third report PDF stayed tracked, and the two patients' names stayed in five tracked files, until the Phase 6b review fixes untracked the PDF and took the names out of four of the files (OPS-55). All of it is in the history pushed to GitHub on 2026-10-04 and 2026-10-19. `docs/career/90-day-plan.html` still holds the names and is the owner's to edit. The same 2026-10-19 push made the `docs/career` files public, with the machine path in the history of 34fbaac7 (DOC-07).
9. Move the checkout off the synced cloud folder it sits in today. FINDINGS lists this for file damage, and it also keeps the local `.env` out of cloud sync.
