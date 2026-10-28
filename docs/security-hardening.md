# Security hardening notes

This page sums up the security work of Phases 3a to 3d and the Phase 5b change to report uploads, in plain words. Each item names the [FINDINGS][f] row it closes or leaves open. The full detail is in [CHANGELOG.md](../CHANGELOG.md) and [FINDINGS.md][f]. The policy and the controls as they stand today are in [SECURITY.md](../SECURITY.md), and the threats per component are in [THREAT_MODEL.md](../THREAT_MODEL.md).

All of this is on the `ui-redesign` branch. This checkout's record of its pushes shows `main` and `ui-redesign` pushed to GitHub on 2026-10-19 at commit 34fbaac7, which holds Phases 3a to 3d and the Phase 5b change; [SECURITY.md](../SECURITY.md) lists the later commits that are not on GitHub. `master` holds none of it.

## At a glance

| Phase | Date | Commits | Theme | FINDINGS rows | Tests added |
|---|---|---|---|---|---|
| 3a | 2026-10-03 | 1ae0f51b, fa94de31 | Configuration, isolation and limits | [BE-08][f], [BE-12][f] to [BE-25][f], [OPS-13][f], [OPS-15][f] to [OPS-18][f], [FE-09][f] | `tests/security/test-env.ts`, `test-primitives.ts`, `test-http-surface.ts`, `frontend/e2e/security-surface.spec.ts` |
| 3b | 2026-10-03 | 68942582 | Sessions and sign-in | [BE-26][f] to [BE-44][f], [FE-12][f] to [FE-15][f], [OPS-14][f], [OPS-19][f] to [OPS-24][f] | `tests/security/test-sessions.ts` (104 checks), `test-safe-redirect.ts`, `frontend/e2e/session-cookies.spec.ts` |
| 3c | 2026-10-04 | 7eeeab46 | Payments, chat safety, supply chain | [BE-45][f] to [BE-83][f], [FE-16][f] to [FE-28][f], [OPS-25][f] to [OPS-34][f], [AI-20][f] | `tests/security/test-payments.ts` (133 checks), `test-chat-safety.ts` (182 checks), `frontend/e2e/chat-safety.spec.ts` |
| 3d | 2026-10-04 | 45ee99a1 | The doctor marketplace, hardened | [BE-84][f] to [BE-91][f], [FE-30][f] to [FE-36][f], [TEST-09][f] to [TEST-15][f], [DOC-04][f] | `tests/security/test-marketplace.ts` (66 checks), `frontend/e2e/marketplace.spec.ts`, `payment-honesty.spec.ts` |
| 5b | 2026-10-17 | 176c4cdb, 3b5ea6a5 | Report uploads as background jobs | [BE-105][f] to [BE-109][f] | `tests/test-report-jobs.ts`, `tests/test-report-clarity-gate.ts`, `tests/long-report-jobs.ts`, `frontend/e2e/report-jobs.spec.ts` |

Check counts are from the last run recorded in CHANGELOG.md for each phase.

## Phase 3a: configuration, isolation and limits

Before this phase the API trusted its configuration, read bodies with no cap, sent wildcard CORS, set no security headers, and left `/mcp` open to anyone.

| Change | Why | FINDINGS |
|---|---|---|
| The server refuses to start on an unsafe configuration: a missing, short or placeholder `JWT_SECRET`, the imaging research override in production, malformed ports or URLs, a payment key without its secret. Compose has no default secret. | The JWT secret fell back to a hard-coded string. Expiry and kill-switch values meant one thing to the check and another to the code. | [BE-08][f], [BE-19][f], [BE-24][f] |
| One request layer for every surface (`src/lib/httpSecurity.ts`): 1 MB JSON and 10 MB uploads, refused with 413 before buffering when the length is declared. | Bodies were read without any cap on REST, platform, journal and MCP routes. | [BE-13][f], [BE-21][f] |
| Uploads are checked by content: real JPEG, PNG or WebP images, PDFs that start with `%PDF-`, at most 20 pages, real workbooks. OCR canvases are capped at 3,000 px and workbooks by rows and cells. | A file was never checked against its declared type; a small file could expand to exhaust memory. | [BE-13][f], [BE-21][f] |
| One CORS allowlist from `CORS_ORIGINS` for REST, `/mcp` and Socket.IO, the WebSocket upgrade included. Security headers on every response. Server header and request timeouts. | Five CORS policies, four of them `*`; Socket.IO reflected any origin; no headers; no timeouts. | [BE-14][f], [BE-21][f], [OPS-16][f] |
| Internal error text stays in the log; clients get a generic body. | Prisma messages with host names and provider bodies reached clients. | [BE-16][f], [BE-25][f] |
| Rate limits per user or client address, with `TRUST_PROXY` as a hop count read from the right of `X-Forwarded-For`. Sign-in failures are limited per account and address, with a ceiling per account. That makes a lockout harder, not impossible: the ceiling itself can block an account for up to 15 minutes (see [SECURITY.md](../SECURITY.md)). A separate per-address limit, 50 requests in 15 minutes on sign-up, sign-in, Google sign-in and the 2FA step, counts successes too, and behind the Next proxy every anonymous caller shares it, so it can block everyone's sign-in for up to 15 minutes ([BE-115][f], open). | The leftmost forwarded address is written by the client; anyone could lock a user out. | [BE-15][f], [BE-18][f], [BE-22][f], [BE-115][f] |
| Language-model spend control (`src/llm/quota.ts`): a kill switch, a per-caller daily quota, a global daily cap, a deadline on every call, the Gemini key in a header, a timeout on every outbound `fetch`. | 27 of 34 outbound calls had no timeout, the Gemini key was in the URL, and no LLM route had a limit. | [BE-15][f], [BE-20][f], [BE-24][f] |
| `/mcp` is closed unless `MCP_API_KEYS` is set. Origin check, capped sessions bound to their key, idle expiry, body cap, rate-limited tool calls, and admin keys for corpus ingest and training. | `/mcp` was open to anyone, with wildcard CORS and unbounded sessions; any peer could run training. | [BE-12][f], [BE-20][f] |
| Socket.IO: origin allowlist, 64 KB buffer, 4,000-character messages, leave and typing only for joined rooms. | Any room could be addressed by a guessed id. | [BE-17][f] |
| Client day keys are validated before they name a row or a folder. | `../` in `dayKey` escaped the image folder. | [BE-23][f] |
| The service images run as non-root users. The frontend may frame itself for the 3D organ viewer. Not covered: the `trainer` stage of `Dockerfile.imaging-ml` still runs as root, and compose builds it for `imaging-ml` because that service sets no target (see [SECURITY.md](../SECURITY.md)). | Every image ran as root; `DENY` blanked the viewer. | [OPS-13][f], [OPS-15][f], [FE-09][f] |
| Follow-up (fa94de31): a development process reaches the production database only when `USE_PRODUCTION_DB=1` is given in the shell. | An editor-launched dev server served tests against production on 2026-10-03 and created 16 throwaway test accounts there. | [OPS-18][f] |

Still open from this phase: anonymous callers behind the Next rewrite share one rate-limit and quota key ([OPS-17][f]).

## Phase 3b: sessions and sign-in

Before this phase the session was a 7-day JWT in `localStorage`, readable by any script on the page and impossible to revoke.

| Change | Why | FINDINGS |
|---|---|---|
| Two httpOnly cookies: a 15-minute access token (`sw_session`) and a 30-day refresh token (`sw_refresh`) scoped to the auth path. Real logout revokes the refresh family; `tokenVersion` signs out every device. | One XSS was an account takeover, and logout only deleted the local copy. | [BE-26][f] |
| HS256 only, with issuer, audience and token type checked on every token kind. | The pending 2FA token and any HMAC variant were accepted wherever a session was. | [BE-27][f] |
| Refresh tokens stored as SHA-256 and rotated on every use; a token rotated in the last 10 seconds answers `409 rotated` instead of ending the family. | Two tabs refreshing at once signed the person out. | [BE-32][f] |
| CSRF: every cross-site write to `/api` gets `403 csrf`, with or without a cookie. The `*` origin never vouches for a write. | Cookie sessions need a CSRF check, and the first version missed login CSRF. | [BE-31][f], [BE-35][f] |
| Google sign-in refuses an unverified email, never links itself to a password account, and refuses a second Google identity with the same email. | Google sign-in trusted an unverified email and linked silently. | [BE-28][f], [BE-40][f] |
| Second proof for sensitive changes: the current password, or a recent sign-in for Google-linked accounts. TOTP seeds encrypted with AES-256-GCM, codes single use, the pending token single use, 429 after five wrong codes. | Password and 2FA changes needed only a session; seeds were plain text; codes could be replayed. | [BE-29][f], [BE-37][f], [BE-38][f], [BE-43][f] |
| The 2FA step returns only id, name, email and role. Bearer mode returns no tokens on a request that carries cookies. | The step leaked the health profile; bearer mode echoed tokens to page script. | [BE-34][f], [BE-36][f] |
| Sign-in redirects accept only paths on this site, checked after normalisation. Stripe return URLs only on allowed origins. The DigiLocker `state` is made by the server. | Open redirects and a client-chosen state. | [BE-30][f], [FE-12][f] |
| Sign out everywhere, a password change and a 2FA change close the user's sockets; the socket uses a 60-second ticket. | Open sockets survived revocation and died after an expiry. | [BE-39][f], [FE-14][f] |
| The browser renews the session before it runs out, and sign-out says so when the server did not confirm it. | After 15 idle minutes chat ran anonymously; a failed sign-out left a 30-day cookie. | [FE-13][f], [FE-15][f] |
| Secrets and switches set in the shell beat the `.env` files. | A file could silently replace a secret given in the shell. | [OPS-14][f], [OPS-22][f] |

Still open from this phase: sign-up tells a caller whether an address has an account ([BE-44][f]); the deployed proxy's address problem for anonymous callers is a deployment decision ([OPS-20][f]).

## Phase 3c: payments, chat safety and the supply chain

Before this phase payments without keys marked things paid, the Stripe webhook accepted unsigned events outside production, and chat had no emergency handling.

| Change | Why | FINDINGS |
|---|---|---|
| `PAYMENTS_MODE` (`disabled`, `sandbox`, `test`, `live`). Unset, it is `sandbox` on a development database and `disabled` in production. Payment routes answer `503 payments_unavailable` when off. Sandbox test payments are labelled and never counted as money. | Checkout without keys set invoices PAID, verify answered success for any session id, and a tip was created PAID for any amount. | [BE-45][f], [BE-60][f], [BE-62][f] |
| A Razorpay payment settles only its own tip, at the amount Razorpay reports, and only when captured. The Razorpay webhook is signed and de-duplicated. | A one-rupee payment could settle any other tip, repeatedly. | [BE-46][f], [BE-63][f] |
| The Stripe webhook needs its secret everywhere, a five-minute tolerance, every `v1` signature, and handles each event once in the same transaction as the state change. | Unsigned events were accepted outside production; a failure part-way made retries look like replays. | [BE-47][f], [BE-56][f], [BE-61][f] |
| One Checkout session per invoice, with an Idempotency-Key; a paid or pending stored session is honoured. | Two clicks opened two sessions; one invoice could be paid twice. | [BE-48][f], [BE-57][f], [BE-69][f], [BE-70][f] |
| Bounded inputs: tips 1 to 5,000 rupees to another doctor, 280-character notes, fees 0 to 100,000, 10 payment requests per user a minute. Tips default to CREATED and only PAID ones count. | Text amounts caused 500s; tips had no cap and could go to yourself; unpaid tips counted. | [BE-49][f], [BE-50][f] |
| Invoices made when the doctor accepts, at the booked fee, voided on decline, with the Checkout page closed first. | Invoices came at booking, at the wrong fee, and stayed payable after a decline. | [BE-58][f], [BE-59][f], [BE-65][f] to [BE-68][f], [BE-71][f] |
| The billing and tip screens claim no more than the server confirmed. | Screens reported demo payments and promised things the code did not do. | [FE-16][f], [FE-18][f] to [FE-28][f] |
| A deterministic red-flag screen in English, Hinglish and Hindi in Devanagari answers possible emergencies with 112, 108 and Tele-MANAS 14416 before any lookup or model call, and stores nothing. | "Crushing chest pain right now" went to a Wikipedia lookup. | [BE-51][f] |
| Chat input validated by a zod schema (user and assistant roles, 2,000 characters, 10 turns). Uploaded and retrieved text in delimited `<context>` blocks in the user turn. A patient's own history is not sent to Wikipedia. | A client `system` turn reached the model; report text sat in the system prompt and became a search query. | [BE-52][f], [BE-53][f], [BE-73][f], [BE-74][f] |
| Generic failure replies that name no provider, key or setting. | Replies told patients to add API keys and named the provider after a failure. | [BE-54][f], [BE-75][f] |
| Supply chain: the unused `docker` package removed, `xlsx` 0.20.3 from the SheetJS CDN, `@huggingface/transformers`, npm overrides, a CI audit gate and Dependabot. | 6 critical and 26 high production advisories. | [OPS-25][f], [OPS-29][f] |
| The API keeps idle connections for 65 seconds, longer than the proxies in front. | The proxy reused sockets the server was closing, which gave 500s. | [OPS-34][f] |

Still open from this phase: spreadsheet parsing on the event loop ([BE-55][f]); one invoice per request is enforced only inside one process ([BE-77][f]); refunds are manual ([BE-78][f]); some legacy and test-mode cases kept on purpose ([BE-79][f]); a model download crash ([BE-80][f]); the embedding model downloads at first use ([OPS-27][f]).

## Phase 3d: the doctor marketplace, hardened

The marketplace came back on by default, so its routes needed their own limits.

| Change | Why | FINDINGS |
|---|---|---|
| Per-user per-minute limits on care team search, hospital match and photos, desk props, the board leaf, the billing scene, board writes, likes, bookings and ratings. One message budget shared by REST and the socket. Each limit has a `RATE_*_PER_MINUTE` override. | These routes had no limit. The first hospital match limit cut off phones after about 30 seconds. | [BE-84][f], [BE-86][f], [BE-89][f] |
| A hospital with no photo answers 204 instead of 404. | Every such card showed as a failed request. | [BE-85][f] |
| DigiLocker sign-ins are bound to the browser that started them with an httpOnly `sw_dl_bind` cookie whose SHA-256 is kept with the state, compared in constant time, single use. | A doctor could hand the start link to someone else. | [BE-42][f], [BE-91][f] |
| DigiLocker API paths keep the `/public` base; a malformed redirect URI is a warning, not a refusal to start. | Calls went to the wrong path; one bad value would have stopped every server. | [BE-87][f], [BE-90][f], [DOC-04][f] |
| `Permissions-Policy` allows geolocation for this site and payment for this site and Razorpay. | `geolocation=()` blocked the Nearby hospitals finder. | [FE-30][f] |
| The report-only CSP names the third-party origins by path; Leaflet loads with sha384 SRI; a failed script tag is removed so the map can retry. | The report was full of expected violations; Leaflet had no integrity check. | [FE-32][f], [FE-33][f], [FE-34][f] |
| The marketplace switch reads the same on both sides, checked over 18 values. | The browser and the API could disagree. | [FE-31][f], [TEST-10][f] |
| `scripts/report-unverified-payments.ts` lists PAID rows no provider confirmed, inside a read-only transaction. | Old fake rows may sit in a database. | [BE-50][f] |

Still open from this phase: the DigiLocker callback has no landing page yet ([BE-88][f]); the REST consultation message has no length cap ([BE-89][f]); the payments-off Playwright test first runs for real in CI ([TEST-15][f]); the CSP is still report-only ([FE-32][f]).

## Phase 5b: report uploads as background jobs

This section was written at commit 36571a22 from the code and from commits 176c4cdb and 3b5ea6a5, before FINDINGS.md and CHANGELOG.md had Phase 5b entries. Commit 81c94023 added them: [BE-105][f] records the owner's decision, and [BE-106][f] to [BE-109][f] the accepted trade-offs that the code comments in `src/report/reportJobs.ts` and `frontend/next.config.js` refer to.

The owner chose to remove every size and page limit for the report analyzer, and only there, so a lab report of any length can be read.

### What changed

| Change | Where |
|---|---|
| `POST /api/report/jobs` takes the raw PDF as the body (`Content-Type: application/pdf`) with no size, page or character cap, and answers 202 with a job id. `GET /api/report/jobs/:id` gives progress and the result; `DELETE` cancels. | `src/api/httpApi.ts` |
| Jobs live in memory in the API process: 2 run at a time (`REPORT_JOB_CONCURRENCY`), the rest wait in order, finished jobs are kept 30 minutes (`REPORT_JOB_RETENTION_MS`), at most 200 (`REPORT_JOB_MAX_FINISHED`). The PDF is let go when its job ends. | `src/report/reportJobs.ts` |
| A job belongs to the caller that created it: the signed-in user, or the client address when anonymous. Anyone else gets the same 404 as a missing job. Job ids are random UUIDs. | `src/report/reportJobs.ts` |
| Each job runs under its owner's request context, so anything charged or saved is charged to the owner. | `src/report/reportJobs.ts` |
| `POST /api/report/analyze` keeps its 10 MB JSON cap, and its 413 names the job route. Its page and character caps are gone. Its PDFs wait in the same queue for the same slots, and a client that leaves cancels the work. | `src/api/httpApi.ts`, commit 3b5ea6a5 |
| OCR reads every page one at a time and frees each page. A scan the server cannot read is refused (422, or 503 `ocr_unavailable`), never analysed as an empty all-clear. Scan clarity is judged on the value lines. | `src/report/ocr.ts`, `src/report/pdfText.ts` |
| Server errors after a cancel or a client disconnect are still logged; only the abort itself ends quietly. | commit 3b5ea6a5 |
| The server's request timeout is 30 minutes (`HTTP_REQUEST_TIMEOUT_MS`) so a large upload can finish on a slow link; headers must still arrive in 15 seconds. | `src/mcp/httpServer.ts` |
| The Next proxy body cap is lifted (`proxyClientMaxBodySize`). | `frontend/next.config.js` |

### Safety rails that stayed

- The `%PDF-` check and the content type check (415).
- The upload rate limit, `RATE_UPLOAD_PER_MINUTE` (default 20 a minute per caller).
- The 3,000 px per-page OCR canvas cap ([BE-21][f]).
- The OCR clarity floor from Phase 5 ([BE-98][f]).
- Chat, the MCP report tool and `/api/manual/q4` keep the 8 MB, 20-page and 60,000-character defaults. `tests/security/test-http-surface.ts` checks that `/api/manual/q4` still refuses a 21-page PDF with 422.

### Accepted trade-offs

- A PDF of any size is buffered whole in API memory, and waiting jobs hold their PDFs with no cap on how many wait or their total size ([BE-106][f]).
- Extraction and analysis run on the API's main thread, so a small but highly compressed PDF can hold up other requests while it is analysed ([BE-106][f]).
- Next 16 has no per-route body setting, so the lifted proxy cap applies to every proxied `/api` route, and Next keeps each proxied body in memory before the backend's own caps see it. Every other backend route still refuses an oversized body after the proxy has read it ([BE-107][f]).
- The 30-minute request timeout applies to every route ([BE-108][f]).
- Jobs end when the server restarts, and a second API instance would need sticky sessions or a shared store ([BE-109][f]).
- Anonymous callers behind the Next proxy share one address, so for them only the unguessable job id separates one job from another ([BE-109][f], [OPS-17][f], [OPS-20][f]).

### Related FINDINGS rows

| Row | What it says | How Phase 5b relates |
|---|---|---|
| [BE-13][f] | Phase 3a added body caps and a 20-page PDF cap | Still true for every route except the two report routes |
| [BE-21][f] | OCR canvas capped at 3,000 px | Kept |
| [BE-103][f] | OCR reads at most 8 pages | Still the default for other callers; the report routes now read every page. FINDINGS marks it partly fixed in Phase 5b: OCR still runs only when the whole text layer is under 80 characters, so scanned pages inside a text PDF are not read. |
| [BE-104][f] | An 8 MB PDF cap behind a 10 MB JSON cap | The report routes no longer apply the 8 MB cap; `POST /api/report/analyze` answers 413 above 10 MB and names the job route. FINDINGS marks it superseded in Phase 5b. |

### Tests

`tests/test-report-jobs.ts` (ownership, cancel, shared slots, both routes over HTTP, logging after a cancel), `tests/test-report-clarity-gate.ts`, `tests/long-report-jobs.ts` (`npm run test:report-long`: a 150-page text PDF, a 40-page scan, cancel), `tests/security/test-http-surface.ts` and `frontend/e2e/report-jobs.spec.ts`.

[f]: hardening/FINDINGS.md
