# Hardening findings

Every defect found while working through the roadmap, with where it stands.
IDs follow the audit's scheme (BE = backend, FE = frontend, OPS = deployment and
tooling, AI = models and data). "Review" means it was found by the adversarial
review that runs after each phase; "baseline" means it was failing before any
work started.

| ID | Severity | Finding | Found by | Status |
|---|---|---|---|---|
| BE-01 | high | Unauthenticated `POST /api/healer/fix` wrote LLM-generated patches to disk with a caller-supplied repo root | audit | fixed, Phase 1 (healer removed) |
| BE-02 | high | `DELETE /api/answers` wiped every saved answer, no auth | audit | fixed, Phase 1 |
| BE-03 | high | `GET /api/answers` and `DELETE /api/answers/:id` had no auth and no owner, so anyone could read other people's health questions and delete them one by one | review | fixed, Phase 1 (answers now belong to the signed-in user; `GET /api/questions` removed) |
| BE-04 | medium | Path traversal in `GET /api/nutrition/organ-evidence?organ=../../x` read any `.json` on disk | review | fixed, Phase 1 |
| BE-05 | medium | Anonymous `refresh:true` on the RAG routes deleted and re-embedded the trained question bank | review | fixed, Phase 1 (web callers can never rebuild; bank corpora only rebuild from the training job) |
| BE-06 | medium | Doctor verification simulator let any doctor account mark itself verified | audit | fixed, Phase 1 |
| BE-07 | medium | Doctor sign-up was only hidden in the UI while the marketplace is parked | review | fixed, Phase 1 (API refuses with 403 `MARKETPLACE_DISABLED`) |
| BE-08 | medium | JWT secret falls back to a hard-coded string; compose default passes the "configured" check | review | open, Phase 3a (env validation refuses to boot in production) |
| BE-09 | low | "Mark all notifications read" also consumed hidden marketplace notifications while parked | review | fixed, Phase 1 |
| BE-10 | medium | Legacy static marketplace page served by the API host and by the frontend's public folder, bypassing every guard | review | fixed, Phase 1 (both copies removed) |
| OPS-01 | high | Dev mode fell back to the production database when `DATABASE_URL_DEV` was unset; `.env` on this machine pointed local work at production | audit | fixed, Phase 1 (dev mode refuses the production database; `tests/test-env-resolution.ts`) |
| OPS-02 | medium | Seeded doctor accounts had a published default password | audit | fixed, Phase 1 (password required, local database only). Production should be checked for `*@softwellness.test` accounts |
| OPS-03 | medium | `FEATURE_MARKETPLACE` set in the repo-root `.env` never reached the Next build, so the two sides could disagree | review | fixed, Phase 1 |
| OPS-04 | medium | Docker frontend image could not be built with the marketplace on | review | fixed, Phase 1 |
| OPS-05 | high | CI stopped at "Lint frontend" (`next lint` no longer exists in Next 16), so no later job ran | review | fixed, Phase 1 (step removed; a real ESLint setup is Phase 6) |
| OPS-06 | medium | CI never ran the new rule tests and never tested the parked backend | review | fixed, Phase 1 (rule tests in the static job; Playwright job starts the API with default flags and requires it) |
| OPS-07 | medium | Shell-set `USE_PRODUCTION_DB=0 ` with a trailing space (cmd.exe) was ignored; `DATABASE_URL_DEV` equal to production was never compared | review | fixed, Phase 1 |
| OPS-08 | low | `scripts/start-public-mcp.cmd` runs `npm start`, which does not exist | review | open |
| OPS-09 | medium | The local `prisma dev` database wedges under connection bursts (every query fails with P1001 until `npm run db:dev:restart`), which made the Playwright suite flaky | test run | mitigated, Phase 1 (pool capped at 3 for local databases, recovery keeps the URL tuning, Playwright runs one worker). A real Postgres for local work is the proper fix |
| FE-01 | medium | `/agents`, `/mcp-tester`, `/medical-hub`, `/flashcards` and the backend `/tester` page were live demo surfaces (one always showed "Diabetes 87%") | audit | fixed, Phase 1 |
| FE-02 | low | About 40 frontend modules and 3 stylesheets had no importers | audit | fixed, Phase 1 |
| FE-03 | low | Daily hero on the platform home: fade-out remounted the art, labels did not match targets, signal count double-counted | audit | fixed, Phase 0 |
| FE-04 | medium | A parked build still showed "Degree pending" for verified doctors and marketplace counts on profiles | review | fixed, Phase 1 |
| FE-05 | low | Kept screens still advertised "Doctors & Patients" while parked | review | fixed, Phase 1 |
| TEST-01 | medium | The e2e spec sent a live, unauthenticated `DELETE /api/answers` to whatever API was configured | review | fixed, Phase 1 (checked from the source instead) |
| TEST-02 | medium | Any sign-up failure (including the 429 rate limit) became a silent skip of every signed-in test | review | fixed, Phase 1 (one shared account per run; refusals fail the run) |
| TEST-03 | low | Two smoke specs used stale selectors | baseline | fixed, Phase 0 |
| AI-01 | high | Imaging accuracy shown in the UI often belongs to a model that is not the one answering; stubs return fake predictions; `metrics-summary.json` is hand-edited | audit | open, Phase 2 |
| AI-02 | medium | Rule-based diseases show "1.0 accuracy" from 1 or 2 hand-written fixtures | audit | open, Phase 2 |
| AI-03 | medium | `tests/test-clinical.ts` fails 2 diabetes cases; `tests/test-report-analyzer.ts` fails 5 report cases | baseline | open, Phases 2 and 5 |
| AI-04 | medium | `ENV IMAGING_SHOW_ALL=1` removal changes nothing: the strict imaging gate is off by default | review | open, Phase 2 |

## Operational items only the owner can do

- Rotate the Gemini, Groq and database credentials that appear in git history; take the old Render deployment offline.
- Check the production database for `dr.ananya@`, `dr.vikram@` and `dr.meera@softwellness.test` and delete or reset them.
- Move the checkout off OneDrive. OneDrive damaged `frontend/node_modules` twice during Phase 1 (a stale Turbopack cache broke `/login`, and a missing Next internal file broke `next build`).
