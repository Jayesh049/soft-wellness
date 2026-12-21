# Threat model

This is a STRIDE threat model of Soft Wellness on the `ui-redesign` branch, written on 2026-10-17 against commit 36571a22 and corrected on 2026-10-29 with the Phase 6b review findings. It lists what is worth protecting, where trust changes hands, and for each component the threats with their mitigation and status.

Soft Wellness gives health education. It does not diagnose, and it has no legal or regulatory approval. Reporting a vulnerability is covered in [SECURITY.md](SECURITY.md). The history of each fix is in [docs/security-hardening.md](docs/security-hardening.md), and every finding with its status is in [docs/hardening/FINDINGS.md](docs/hardening/FINDINGS.md).

**Local Compose update, 21 December 2026.** The historical rows below describe the reviewed revision. OPS-59 now has an explicit non-root `server` target for imaging, a read-only artifact mount and a loopback host binding on port 8091. Runtime checks remain outstanding. The separate trainer stays opt-in. Other published services, optional secrets and data handling risks still need review.

## How to read the status column

| Status | Meaning |
|---|---|
| Mitigated | A control in the code handles it. The cell names the code path and the FINDINGS row. |
| Accepted | A known trade-off kept on purpose. The cell says whose decision it was and where it is recorded. |
| Open | Not handled yet. The cell gives the FINDINGS id, or says "not in FINDINGS" when this review found it and no row exists yet. |

Phase 5b note: at commit 36571a22 `docs/hardening/FINDINGS.md` and `CHANGELOG.md` had no Phase 5b entries. Commit 81c94023 added them: BE-105 records the owner's upload decision and BE-106 to BE-109 its accepted trade-offs. The report-job rows below cite those rows next to the code and commits 176c4cdb and 3b5ea6a5.

## System overview

| Component | What it is | Runs where |
|---|---|---|
| Browser and Next proxy | The Next.js frontend. Its `/api` rewrite proxies every browser API call to the backend, so cookies stay same-origin. | Vercel in the old deployment; `npm run dev` on port 3001 or the compose `frontend` service locally |
| Backend HTTP server | One Node process: the REST API under `/api`, the platform API under `/api/platform`, Socket.IO for consultations, and MCP at `/mcp` (`src/mcp/httpServer.ts`) | Render in the old deployment; port 3333 locally |
| Report upload jobs | The background reader for lab report PDFs and scans (`src/report/reportJobs.ts`), inside the API process | Same process as the API |
| PostgreSQL | All persistent data, through Prisma (`prisma/schema.prisma`) | A hosted database in production; `prisma dev` or the compose `postgres` service locally |
| Imaging sidecar | A Flask service that serves the evaluated TorchScript models (`ml/serve_imaging/app.py`). A second, optional disease corpus sidecar (`Dockerfile.disease-ml`) serves the MCP admin tools. | Separate containers |
| LLM providers | Groq, Gemini, OpenAI, OpenRouter and Anthropic, called by the API for chat, RAG synthesis and the yoga guide; Wikipedia for live lookups | Third-party internet services |
| Payment providers | Stripe Checkout for invoices, Razorpay for tips, both with signed webhooks | Third-party internet services |
| DigiLocker and Google OAuth | DigiLocker for doctor verification, Google Identity for sign-in | Third-party internet services |
| MCP clients | Agent tools that call the MCP server over HTTP with an API key, or over stdio as a local process | Anywhere (HTTP) or the same machine (stdio) |
| Local developer machine | The checkout, its `.env` files, the local database and the dev servers | The owner's laptop |

## Assets

| Asset | Where it lives | Why it matters |
|---|---|---|
| Patient health data: profile (medications, conditions, allergies, date of birth, phone), chat questions and saved answers, journal entries, reminders, consultation messages and recordings | PostgreSQL | Personal health data. Leaking or changing it harms a real person. |
| Uploaded lab reports and their analyses | API memory while a job waits or runs; finished results for up to 30 minutes; the browser tab's `sessionStorage`; the browser's `localStorage` for past reports kept outside an account (FE-68); saved answers and journal entries in PostgreSQL | Personal health data. Large and attacker-controlled on the way in. |
| Account credentials | bcrypt password hashes, refresh-token SHA-256 hashes and encrypted TOTP seeds in PostgreSQL; session cookies in the browser | Account takeover. |
| Server secrets | Environment variables only, named in `.env.example`: `JWT_SECRET`, `TOTP_ENCRYPTION_KEY`, the model provider keys (`GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY`), payment keys and webhook secrets, `DIGILOCKER_CLIENT_SECRET`, `MCP_API_KEYS`, `MCP_ADMIN_KEYS`, `IMAGING_ML_SECRET`, `DISEASE_ML_SECRET`, the `DATABASE_URL*` values | Each one unlocks money, data or spend. |
| Money state | Invoices, tips and payment events in PostgreSQL | A wrong PAID row is a false record of money. |
| Model integrity | Served model files, their `torch-meta.json`, `data/imaging-test/metrics-summary.json` | A swapped model would answer under another model's evaluation. |
| RAG corpus and question bank | PostgreSQL | Poisoned reference text would reach chat answers. |
| Language-model budget | Provider accounts | Abuse turns into a bill. |
| Service availability | The single API process | One process serves every user. |

## Trust boundaries

| No. | Boundary | What crosses it | Trusted side |
|---|---|---|---|
| 1 | Internet to the Next frontend | Every browser request, cookies, uploads | Next |
| 2 | Next proxy to the API | Proxied `/api` calls. Next does not append to `X-Forwarded-For`. | API |
| 3 | API to PostgreSQL | All reads and writes, through Prisma | Database |
| 4 | API to the sidecars | Image uploads (base64) and model answers, with an optional shared secret | API |
| 5 | API to model providers and Wikipedia | Patient questions, context text, provider keys in headers | API |
| 6 | API and providers, both ways | Checkout and order calls out; signed webhooks in | API |
| 7 | Browser and API to Google and DigiLocker | ID tokens, OAuth codes, state, the DigiLocker bind cookie | API |
| 8 | MCP clients to `/mcp` | JSON-RPC calls with an API key; stdio as a local process | API |
| 9 | Developer machine to everything | `.env` secrets, the production database switch, git history | The owner |

## STRIDE per component

S spoofing, T tampering, R repudiation, I information disclosure, D denial of service, E elevation of privilege.

### 1. Browser and Next proxy

| | Threat | Mitigation | Status |
|---|---|---|---|
| S | A script on the page steals the session token | Session and refresh tokens are httpOnly cookies; script can read only `sw_exp`, the expiry time (`src/api/platformAuth.ts`) | Mitigated (BE-26) |
| S | Another site posts a sign-in form and plants the attacker's session (login CSRF) | Every POST, PUT, PATCH or DELETE `/api` request from a browser needs an allowed or same-host Origin, with or without a cookie (`isCrossSiteWrite` in `src/lib/httpSecurity.ts`) | Mitigated (BE-31, BE-35) |
| T | Markup in a chat answer or report text runs as script | Answers render as text; the only `dangerouslySetInnerHTML` uses are fixed boot scripts in the source (`frontend/app/layout.tsx`, `AuthForm.tsx`, `welcome/home/theme.tsx`); `frontend/e2e/chat-safety.spec.ts` checks that a `<script>` and an `onerror` image in an answer never run | Mitigated (BE-52, roadmap test 25) |
| T | An injection elsewhere is not stopped by the browser | The frontend CSP is report-only and allows `'unsafe-inline'` and `'unsafe-eval'` for scripts (`frontend/next.config.js`) | Open (FE-32: report-only; enforcing it is not scheduled) |
| T | A CDN serves a changed third-party script | Leaflet loads with sha384 Subresource Integrity (`CareTeamView.tsx`); CSP script sources are named by path. Razorpay `checkout.js` and Google Identity load without SRI. | Mitigated for Leaflet (FE-32, FE-34); open for Razorpay and Google, not in FINDINGS |
| T | The sign-in `next` parameter sends the user to another site | `safeNextPath` checks the normalised path (`frontend/lib/safe-redirect.ts`) | Mitigated (BE-30, FE-12) |
| R | A user denies an action they took in the browser | No browser-side record; see the API rows | Not applicable here |
| I | The site is framed to trick clicks or read pixels | `X-Frame-Options: SAMEORIGIN` (enforced); the 3D organ viewer is framed only from this site | Mitigated (FE-09) |
| I | A shared computer shows the last report result or older health data | The last result stays in that tab's `sessionStorage` (`frontend/lib/report-organ-session.ts`) and leaves when the tab closes. Other health data stays in `localStorage` after the tab closes: past reports with their lab values (`hj_entries_v1`, up to 50), notes (`hj_notes_v1`) and reminders (`hj_reminders_v1`) whenever the journal API is not used (signed out, or the API fails; `frontend/lib/journal-store.ts`), disease-check history with the result, risk level and score (up to 100; `frontend/lib/history.ts`), Lab results ticks and the profile's full name (`hj_profile_name_v1`; `frontend/lib/use-health-journal-session.tsx`) | Accepted for the tab's result (by design, not in FINDINGS); open for the `localStorage` data (FE-68) |
| D | Huge bodies through the proxy | `proxyClientMaxBodySize` is lifted for every proxied route, so Next holds each body in memory before the backend's caps apply (`frontend/next.config.js`) | Accepted (BE-107; owner's "no limits" choice for report uploads, Phase 5b, commit 176c4cdb) |
| D | One anonymous user spends the anonymous rate-limit budget for everyone | Behind the Next rewrite anonymous callers share the frontend's address; signed-in callers are keyed by user | Open (OPS-17, OPS-20) |
| E | Hidden marketplace screens are reached by editing the client | The API enforces the switch: parked routes answer 404 and doctor sign-up 403 (`src/lib/featureFlags.ts`) | Mitigated (BE-07, FE-31) |

### 2. Backend HTTP server

| | Threat | Mitigation | Status |
|---|---|---|---|
| S | A forged or altered JWT, `alg=none`, or a pending 2FA token used as a session | HS256 only, issuer, audience and `typ` pinned on every check (`src/api/platformAuth.ts`) | Mitigated (BE-27) |
| S | A weak or placeholder signing secret | Boot refuses a missing, short, low-variety or placeholder `JWT_SECRET` (`src/config/env.ts`) | Mitigated (BE-08, BE-24) |
| S | Password or 2FA code guessing | Failure-only limiters per account and address with a per-account ceiling; 429 after five wrong codes; a per-address limit of 50 requests in 15 minutes on sign-up, sign-in, Google sign-in and the 2FA step (`src/api/doctorPlatformApi.ts`) | Mitigated (BE-22, BE-29) |
| S | A forged `X-Forwarded-For` to dodge limits | `TRUST_PROXY` is a hop count read from the right (`clientIp` in `src/lib/httpSecurity.ts`) | Mitigated (BE-18) |
| S | Sign-up reveals that an address has an account | Sign-up answers `registered` for a taken address | Open (BE-44) |
| T | A cross-site form changes data with the user's cookies | CSRF guard on every POST, PUT, PATCH or DELETE `/api` request (`src/mcp/httpServer.ts` runs `isCrossSiteWrite`) | Mitigated (BE-31, BE-35) |
| T | Path traversal through query values | The organ evidence name and `dayKey` are validated before they name a file or row | Mitigated (BE-04, BE-23) |
| T | A socket joins or speaks in someone else's consultation | Origin allowlist on the handshake and upgrade, 60-second ticket, leave and typing only in joined rooms, 4,000-character messages (`src/realtime/consultSocket.ts`) | Mitigated (BE-17, BE-21, FE-14) |
| R | A user denies a sign-in, a 2FA change or a moderation decision | There is no audit table in `prisma/schema.prisma`; only server logs remain | Open (not in FINDINGS) |
| I | Internal error text (database hosts, provider bodies) reaches the client | Generic bodies; details in the server log | Mitigated (BE-16, BE-25, BE-54) |
| I | Another user's saved answers are listed | Answers belong to the signed-in user (`Answer.userId`) | Mitigated (BE-03) |
| I | The 2FA step leaks the health profile, or bearer mode echoes tokens to page script | Only id, name, email and role before the code; no tokens in the body when a session cookie is present | Mitigated (BE-34, BE-36) |
| D | Failed sign-ins with someone's email lock them out | Only failures count: 10 in 15 minutes per account and address, plus a ceiling of 100 per account from any address (`src/api/doctorPlatformApi.ts`). 100 failures from several addresses, or 10 through the shared Next proxy address (OPS-17), still block the account for up to 15 minutes | Open (not in FINDINGS; BE-22 narrowed it) |
| D | Everyone's sign-in is blocked through the shared proxy address | `authAddressLimiter` counts every request, successes included, to sign-up, sign-in, Google sign-in and the 2FA step: 50 in 15 minutes per client address (`src/api/doctorPlatformApi.ts`). Behind the Next proxy every anonymous caller has the same address (OPS-17), so 50 such requests from all users together block sign-in and sign-up for everyone for up to 15 minutes | Open (BE-115) |
| D | Oversized bodies | 1 MB JSON, 10 MB uploads, 413 before buffering a declared length (`readBodyLimited`); the report routes are the exception (component 3) | Mitigated (BE-13) |
| D | Slow or stuck requests | Headers must arrive in 15 seconds; the whole request may take 30 minutes on every route (`HTTP_REQUEST_TIMEOUT_MS`), raised for report uploads | Accepted (BE-108; Phase 5b, `src/mcp/httpServer.ts`) |
| D | A pathological workbook blocks the event loop | `sheetRows` and a cell cap bound it, but parsing is synchronous | Open (BE-55) |
| D | A cut-off model download crashes the process | Seen in the embedding smoke test | Open (BE-80) |
| D | Rate limits reset on restart and are not shared between instances | Counters in memory (`src/lib/rateLimit.ts`) | Accepted (BE-84 known limit) |
| E | Dangerous surfaces: the self-healing agent wrote patches to disk, a wipe-all route, doctor self-verification | Removed | Mitigated (BE-01, BE-02, BE-06) |
| E | A Google-only account changes its password or 2FA without proof | A sign-in within the last 10 minutes is required | Mitigated (BE-29, BE-38) |

### 3. Report upload jobs

| | Threat | Mitigation | Status |
|---|---|---|---|
| S | Another caller reads or cancels my job | Jobs are keyed by the owner's caller key; anyone else gets the same 404 as a missing job; ids are random UUIDs (`getReportJob`, `cancelReportJob` in `src/report/reportJobs.ts`; `tests/test-report-jobs.ts`) | Mitigated (BE-105; commit 176c4cdb) |
| S | Two anonymous users behind the Next proxy share one caller key | Their key is the shared client address, so only the unguessable job id separates them | Accepted (BE-109, OPS-17, OPS-20) |
| T | A non-PDF, or a file with a PDF name, reaches the parser | `Content-Type: application/pdf` required and the body must start with `%PDF-`, else 415 (`src/api/httpApi.ts`) | Mitigated (commit 176c4cdb) |
| T | A crafted PDF exploits pdfjs or tesseract | The parsers run inside the API process with no sandbox; dependencies are audited in CI | Open (not in FINDINGS) |
| T | An unreadable scan is analysed as an empty, all-clear report | OCR failures are refused (422, or 503 `ocr_unavailable`); scan clarity is judged on the value lines (`checkScanClarity` in `src/report/pdfText.ts`; `tests/test-report-clarity-gate.ts`) | Mitigated (BE-98, BE-99; commits 176c4cdb and 3b5ea6a5) |
| R | Work or quota is charged to whoever's request happened to start a job | Each job runs under its owner's request context (`runWithRequestContext` in `src/report/reportJobs.ts`) | Mitigated (commit 176c4cdb) |
| I | Results stay in server memory | The PDF is dropped when the job ends; the result is kept 30 minutes (`REPORT_JOB_RETENTION_MS`), at most 200 finished jobs, then dropped | Accepted (BE-105, BE-109; Phase 5b) |
| D | A PDF of any size exhausts memory | No size, page or character cap on `POST /api/report/jobs`; the body is buffered in full; waiting jobs hold their PDFs with no cap on how many wait; extraction runs on the main thread. Bounded only by the upload limit (`RATE_UPLOAD_PER_MINUTE`, default 20 a minute per caller), `REPORT_JOB_CONCURRENCY` runners (default 2), one OCR page at a time with `page.cleanup()` and a 3,000 px side cap (BE-21), and cancel on disconnect or DELETE | Accepted (BE-105, BE-106; owner's "no limits" choice, Phase 5b; recorded in `src/report/reportJobs.ts` and `frontend/next.config.js`) |
| D | A restart loses every job; a second instance cannot see the first one's jobs | Jobs live in memory in one process; the 404 tells the user to upload again | Accepted (BE-109; Phase 5b, `src/report/reportJobs.ts`) |
| E | The report routes' lifted caps reach other callers | Chat, the MCP tool and `/api/manual/q4` keep the 8 MB, 20-page and 60,000-character defaults; only the report routes pass `REPORT_ROUTE_EXTRACT`; `tests/security/test-http-surface.ts` checks that `/api/manual/q4` still refuses a 21-page PDF | Mitigated (BE-105; `src/report/pdfText.ts`, commit 176c4cdb) |

### 4. PostgreSQL

| | Threat | Mitigation | Status |
|---|---|---|---|
| S | A development process writes to the production database | Production only when `USE_PRODUCTION_DB=1` is given in the shell; `.env` alone falls back to the dev database (`scripts/load-env-override.mjs`; `tests/test-env-resolution.ts`) | Mitigated (OPS-01, OPS-07, OPS-18) |
| S | Database credentials from git history are used | Rotation is the owner's task | Open (FINDINGS owner list) |
| T | SQL injection | Queries go through Prisma; the raw statements in `src` bind every value as a parameter (`src/api/doctorPlatformApi.ts` profile upsert, `src/api/httpApi.ts` corpus percentile) | Mitigated (not a FINDINGS row) |
| T | A row is marked PAID without a provider | No simulated path; tips default to CREATED; `scripts/report-unverified-payments.ts` lists old rows read only | Mitigated (BE-45, BE-50) |
| T | Two API instances create two invoices for one request | Only a per-patient lock inside one process prevents it | Open (BE-77) |
| R | A payment's history cannot be shown | Provider events are stored once in `PaymentEvent`, in the same transaction as the state change | Mitigated (BE-47, BE-56) |
| I | Health data read by someone with database access | Passwords are bcrypt hashes, refresh tokens SHA-256 hashes, TOTP seeds AES-256-GCM; other health fields are plain columns that the application does not encrypt | Open (not in FINDINGS) |
| I | The local compose database is reachable from the network | `docker-compose.yml` publishes Postgres on host port 5434 with a fixed development password | Open (not in FINDINGS; local stack only) |
| D | Connection bursts wedge the local `prisma dev` server | Pool capped at 3 locally; one grouped ratings query | Mitigated (OPS-09, OPS-26, OPS-31) |
| E | Seeded doctor accounts with a published password | Seeding needs an explicit password and a local database; production still to be checked by the owner | Mitigated in code (OPS-02); owner check open |

### 5. Imaging sidecar

| | Threat | Mitigation | Status |
|---|---|---|---|
| S | Something other than the API calls the sidecar | `IMAGING_ML_SECRET` in the `X-Disease-ML-Secret` header gates every route except `/health`, but only when it is set; the boot check does not require it; compose leaves it empty and publishes port 8091; the check is a plain string comparison, not constant time (`ml/serve_imaging/app.py`) | Open (not in FINDINGS) |
| S | The same for the disease corpus sidecar | `DISEASE_ML_SECRET` is optional and compose publishes port 8090 | Open (not in FINDINGS) |
| T | A swapped model file or metadata answers under another evaluation | Served only when the SHA-256 of `model.torchscript` and `torch-meta.json` match the evaluated summary; the cache is keyed by those hashes; a Git LFS pointer is refused; the API checks the hash again | Mitigated (AI-11, AI-27, AI-37) |
| T | A withdrawn model is served under the research override | Withdrawal is checked before the override; `IMAGING_SERVE_UNVALIDATED` is a boot error in production | Mitigated (AI-38, BE-93) |
| T | Compose mounts the local artifacts folder over the image | The hash gate still fails closed | Open (OPS-36) |
| R | Nobody can tell which model answered | Every answer carries `modelSha256`; history stores it | Mitigated (FE-42) |
| I | Numbers of unserved models leak through the model listing | The listing needs the shared secret and quotes numbers only for servable rows | Mitigated (AI-17, AI-38, BE-92) |
| D | Huge or odd images | Images reach the sidecar through the API, which caps them at 10 MB and checks the type; a 16-bit upload for a slug without a window answers 415 | Mitigated (BE-13, AI-59) |
| E | A compromised sidecar process runs as root | The `server` stage of `Dockerfile.imaging-ml` runs as the user `imaging`. The compose `imaging-ml` service sets no build target, so it builds the last stage, `trainer`, which has no `USER` line and runs the training pipeline as root instead of the sidecar | Mitigated for the `server` stage (OPS-13); open under compose (not in FINDINGS) |

### 6. LLM providers

| | Threat | Mitigation | Status |
|---|---|---|---|
| S | A client sends its own `system` turn | The zod schema allows only user and assistant roles (`src/api/patientChat.ts`) | Mitigated (BE-52) |
| T | Prompt injection from an uploaded report or retrieved text | That text travels in the user turn inside `<context>` blocks whose tags are neutralised, never in the system prompt | Mitigated (BE-53); the residual risk that a model follows text inside the context is accepted |
| T | An emergency message gets a model or lookup answer | A fixed red-flag screen in English, Hinglish and Hindi in Devanagari answers first with 112, 108 and 14416 and calls nothing (`src/safety/redFlags.ts`) | Mitigated (BE-51); a pattern list misses phrasing outside it |
| T | A cut-off reply is shown as a full answer | Gemini calls get 4096 output tokens, and a Gemini reply that stops at the limit (`MAX_TOKENS`) or a Groq reply cut off at its limit (`length`) counts as a failure. The Anthropic, OpenAI and OpenRouter calls (900 output tokens in the patient chat, 1200 in the shared helper's Anthropic call) return the text without checking why it stopped (`src/api/patientChat.ts`, `src/llm/freeLlm.ts`) | Mitigated for Gemini and Groq (BE-82, BE-83); open for Anthropic, OpenAI and OpenRouter (BE-116) |
| R | Nobody knows which provider wrote an answer | `llmProvider` is stored; `none` for the fallback | Mitigated (BE-75) |
| I | Patient questions and report text reach a third party | Inherent when a model answers; `LLM_DISABLED=1` or `PATIENT_CHAT_DISABLE_LLM=1` keeps them local; a patient's own history is not sent to Wikipedia as a search query | Accepted by design (not a FINDINGS row); lookups mitigated (BE-73, BE-74) |
| I | A provider key travels in a URL or leaks from git history | The Gemini key moved to a header; rotation of the keys in history is the owner's task | Mitigated (BE-15); rotation open (FINDINGS owner list) |
| I | Provider error text reaches the client | Generic replies naming no provider or setting | Mitigated (BE-25, BE-54, BE-75) |
| D | Abuse runs up the bill | `LLM_DISABLED`, per-caller (default 50) and global (default 2000) daily quotas, a deadline on every call, the chat rate limit (`src/llm/quota.ts`) | Mitigated (BE-15, BE-20, BE-24); counters in memory are accepted |
| D | A provider is down | Fallback to the next provider or a labelled static answer; `503 llm_unavailable` | Mitigated (BE-11, BE-25) |
| E | The chat model gets tools or write access | The patient chat sends text and receives text; it calls no tools | Mitigated (`src/api/patientChat.ts`) |

### 7. Payment providers

| | Threat | Mitigation | Status |
|---|---|---|---|
| S | A forged Stripe webhook | `STRIPE_WEBHOOK_SECRET` required everywhere, raw bytes, five-minute tolerance, every `v1` signature tried (`src/api/stripe.ts`) | Mitigated (BE-47) |
| S | Something is marked paid with no provider | `PAYMENTS_MODE`; `disabled` in production by default; `sandbox` and `test` refused in production and on a production database; 503 `payments_unavailable` (`src/payments/mode.ts`) | Mitigated (BE-45, BE-60, BE-61) |
| T | One Razorpay payment settles a different or larger tip | The tip's own order, an unpaid tip, a valid signature, and Razorpay's record of order, amount and currency; only `captured` counts | Mitigated (BE-46, BE-63) |
| T | One invoice is paid twice | Open sessions reused with an Idempotency-Key; a paid or pending stored session is honoured | Mitigated (BE-48, BE-57, BE-69, BE-70) |
| T | Return URLs taken from the request body | Built only from allowed origins | Mitigated (BE-30) |
| R | A crash part-way loses or repeats a payment | The event and its state change are one transaction; a failure answers 500 so the provider retries | Mitigated (BE-56) |
| R | Refunds and some test-mode payments are not tracked | Refunds are manual; Stripe test-mode sessions are not tagged as test payments | Open (BE-78); accepted (BE-79) |
| I | Payment keys reach the browser | Only the publishable `NEXT_PUBLIC_*` keys are public; secrets stay server-side; provider errors stay in the log | Mitigated (Phase 3c) |
| D | Payment routes are hammered | 10 payment requests per user a minute | Mitigated (BE-49) |
| E | A tip to yourself, negative fees, unbounded notes | Whole rupees 1 to 5,000 to another doctor, 280-character notes, fees 0 to 100,000 | Mitigated (BE-49) |

### 8. DigiLocker and Google OAuth

| | Threat | Mitigation | Status |
|---|---|---|---|
| S | An unverified Google email takes over an account | 403 `EMAIL_NOT_VERIFIED`; no silent link to a password account | Mitigated (BE-28) |
| S | A second Google identity with the same email | 409 `GOOGLE_ACCOUNT_MISMATCH` | Mitigated (BE-40) |
| S | A token minted for another app | The ID token is verified with `GOOGLE_CLIENT_ID` as its audience (`src/api/platformGoogleAuth.ts`) | Mitigated (not a FINDINGS row) |
| S | A DigiLocker callback completed in another browser | `sw_dl_bind` httpOnly cookie scoped to the callback path; only its SHA-256 is kept with the state; compared in constant time; single use | Mitigated (BE-42) |
| T | The client chooses the DigiLocker `state` | The server generates it; one ten-minute state per doctor | Mitigated (BE-30, BE-42) |
| R | Not identified | | |
| I | The DigiLocker client secret or bind cookie leaks | Server-side only; the redirect URI must go through the frontend's `/api` path (owner list) | Mitigated (BE-42, BE-87) |
| D | A DigiLocker call on a server without credentials | 503 `digilocker_unavailable` | Mitigated (BE-33) |
| E | A doctor marks their own account verified | The verification simulator was removed; in `src`, only the DigiLocker callback sets a doctor's `verified` flag (`src/api/doctorPlatformApi.ts`) | Mitigated (BE-06) |

DigiLocker is not offered to users yet: the callback answers JSON with no landing page, and Profile has no start button (BE-88, open).

### 9. MCP clients

| | Threat | Mitigation | Status |
|---|---|---|---|
| S | Anonymous use of `/mcp` | Closed unless `MCP_API_KEYS` is set (503); 401 for a missing or wrong key; keys of 16 or more characters compared in constant time over SHA-256 (`src/mcp/httpServer.ts`) | Mitigated (BE-12, BE-19) |
| S | A web page drives `/mcp` from a browser (DNS rebinding) | A browser Origin off the allowlist gets 403 | Mitigated (BE-12) |
| T | Another key uses or closes my session | Sessions are bound to the hash of the key that opened them | Mitigated (BE-20) |
| R | Calls cannot be tied to a client | Quota and limits are charged to `mcp:` plus the key hash | Mitigated (BE-20) |
| I | Report tools read large PDFs | The MCP report tool keeps the 8 MB and 20-page caps | Mitigated (`src/report/pdfText.ts`) |
| D | Session or body exhaustion | 32 sessions, 4 per key, 10 idle minutes, 30 new sessions a minute per address, 10 MB bodies, tool calls rate limited | Mitigated (BE-20); in memory, accepted |
| E | Any key calls the corpus ingest and training tools | Those tools need a key in `MCP_ADMIN_KEYS` | Mitigated (BE-12) |
| E | The stdio transport has full access | It is a local process started by the machine's own user | Accepted (Phase 3a) |

### 10. Local developer machine

| | Threat | Mitigation | Status |
|---|---|---|---|
| S | A dev process or test run touches production | Shell-only production switch; payments sandbox refused on a production database URL | Mitigated (OPS-18, BE-60) |
| T | `.env` silently replaces a secret given in the shell | Shell values win for secrets and switches | Mitigated (OPS-14, OPS-22) |
| T | Another session stashes or rewrites working files | Check `git stash list` first; commit only your own paths | Mitigated (OPS-43) |
| T | Cloud sync turns files into placeholders mid-run | Image folders pinned; moving the checkout is the owner's task | Mitigated (OPS-37); open (OPS-47, FINDINGS owner list) |
| R | Not identified | | |
| I | Real lab reports and patient names in git history | Commit 518f0779 stopped tracking two real lab reports. The Phase 6b review fixes untracked a third report PDF, made `.gitignore` ignore root PDFs in any letter case, and took the two patients' names out of four tracked files. Older commits, and GitHub since the 2026-10-04 push, still hold all of it, and `docs/career/90-day-plan.html` still holds the names | Open (OPS-51, OPS-55; owner's decision) |
| I | Keys that were committed in the past | Rotation is the owner's task | Open (FINDINGS owner list) |
| I | `.env` sits in a synced cloud folder | Moving the checkout off it (FINDINGS owner list, listed there for file damage) | Open |
| I | The account name in committed model metadata | Four `torch-meta.json` files record a local cache path | Open (OPS-46); OPS-50 fixed the same leak in `baselines.json` |
| D | Disk or memory runs out during long jobs | Guards suspend trainers; one trainer at a time | Mitigated (OPS-40, OPS-41) |
| E | Compose services reachable from the local network | Postgres (fixed password), the API and both sidecars (empty secrets by default) are published on all interfaces by `docker-compose.yml` | Open (not in FINDINGS) |
| T | A compromised dependency or an unpinned download | `npm audit` in CI and Dependabot; OCR reads the committed language data; the local embedding model still downloads at first use without a pinned revision | Mitigated in part (OPS-25, OPS-27 partly fixed); open (OPS-27) |

## Open items in one place

| Item | Component | Reference |
|---|---|---|
| Frontend CSP report-only, with inline and eval scripts | Browser | FE-32 |
| Razorpay and Google scripts without SRI | Browser | not in FINDINGS |
| Health data in `localStorage` after the tab closes | Browser | FE-68 |
| Anonymous callers share one address behind the proxy | Browser, report jobs | OPS-17, OPS-20 |
| Sign-up reveals registered addresses | API | BE-44 |
| Failed sign-ins can still block an account for up to 15 minutes | API | not in FINDINGS (BE-22 narrowed it) |
| The per-address sign-in limit, shared behind the proxy, can block everyone's sign-in for up to 15 minutes | API | BE-115 |
| Cut-off replies from Anthropic, OpenAI and OpenRouter are shown as full answers | LLM providers | BE-116 |
| No audit table for sign-ins, 2FA changes and moderation | API | not in FINDINGS |
| Workbook parsing on the event loop | API | BE-55 |
| Model download crash | API | BE-80 |
| PDF parsers run unsandboxed in the API process | Report jobs | not in FINDINGS |
| Duplicate invoices across instances | PostgreSQL | BE-77 |
| Health fields not encrypted by the application | PostgreSQL | not in FINDINGS |
| Sidecar secrets optional, ports published, plain comparison | Sidecars | not in FINDINGS |
| Compose mounts the local artifacts folder | Imaging sidecar | OPS-36 |
| Compose builds the root `trainer` stage for `imaging-ml` instead of the sidecar | Imaging sidecar | not in FINDINGS |
| Manual refunds | Payments | BE-78 |
| DigiLocker landing page | DigiLocker | BE-88 |
| Key rotation, old deployment, git history | Developer machine | FINDINGS owner list, OPS-51, OPS-55 |
| Account name in model metadata | Developer machine | OPS-46 |
| Unpinned embedding model download | Developer machine | OPS-27 |

## Accepted trade-offs in one place

| Trade-off | Decided by | Recorded in |
|---|---|---|
| No size, page or character cap on report uploads; whole PDFs buffered; analysis on the main thread; Next proxy body cap lifted for every route; 30-minute request timeout | The owner, Phase 5b | BE-105 to BE-108; `src/report/reportJobs.ts`, `frontend/next.config.js`, `src/mcp/httpServer.ts`, commits 176c4cdb and 3b5ea6a5 |
| Report jobs, rate limits, LLM quotas and MCP sessions live in memory in one process | Design, Phases 3a, 3d and 5b | `src/lib/rateLimit.ts`, `src/llm/quota.ts`, `src/report/reportJobs.ts`, BE-84 |
| Patient text reaches model providers when a model answers | Design | `src/api/patientChat.ts` |
| Stripe test-mode payments not tagged as test payments | Review, Phase 3c | BE-79 |
| The stdio MCP transport has full access | Design, Phase 3a | `src/mcp/httpServer.ts` |
