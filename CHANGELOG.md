# Changelog

Notable changes, newest first. One entry per phase of the hardening roadmap.

## Phase 1: remove dangerous surfaces (2026-10-02)

- Removed the self-healing dev agent (`src/healer`, `/api/healer/*`), the `/agents`, `/mcp-tester`, `/medical-hub` and `/flashcards` pages, the static `/tester` and `/platform` pages served by the API, the root HTML prototypes, and about 40 frontend modules that nothing imported. The chat-model badge now reads `llmProvider` from `GET /api/health`.
- Parked the doctor marketplace behind `FEATURE_MARKETPLACE` (default off): its `/api/platform` routes answer 404, doctor sign-up is refused, the socket keeps only notification pushes, and the platform UI shows home, profile, reminders and settings. The frontend build reads the same switch, and Docker and compose pass it to both sides.
- Saved chat answers belong to the signed-in user (new `Answer.userId`): listing and deleting need a session and only ever touch your own rows. The open `GET /api/questions` listing and the wipe-all `DELETE /api/answers` route are gone.
- Closed a path traversal in `GET /api/nutrition/organ-evidence`, stopped web callers from rebuilding the trained RAG corpus, and removed the doctor verification simulator.
- Dev mode (`USE_PRODUCTION_DB=0`) never falls back to the production database and refuses to start when that is the only URL; command-line values for `USE_PRODUCTION_DB`, `FEATURE_MARKETPLACE` and `PORT` now beat the `.env` files. The doctor seed needs an explicit password and only runs against a local database.
- Tests: `tests/test-feature-flags.ts`, `tests/test-env-resolution.ts`, `tests/test-removed-routes.ts`; Playwright specs for removed and parked surfaces, page health on every route, and answer ownership. One shared test account per run. CI runs the rule tests and starts the API for the Playwright job; the dead `next lint` step is gone.
- Full list with status: `docs/hardening/FINDINGS.md`.

## Phase 0: safety net and baseline (2026-10-02)

- Daily hero on the platform home: fixed the fade-out between heroes, button labels that did not match where they go, and a signal count that double-counted the next visit.
- `npm run test:all` runs every `tests/test-*.ts` script against the local dev database and prints one pass/fail line per script.
- Local preview config (`.claude/launch.json`) points at this checkout and forces the local database.
- Playwright smoke spec matches the current login page (tabs are links).
- Baseline recorded before any hardening work: typecheck clean; 12 of 14 test scripts pass (`test-clinical.ts` fails 2 diabetes cases, `test-report-analyzer.ts` fails 5 report cases); Playwright 9 of 9 after the selector fix.
