# Changelog

Notable changes, newest first. One entry per phase of the hardening roadmap.

## Phase 0: safety net and baseline (2026-10-02)

- Daily hero on the platform home: fixed the fade-out between heroes, button labels that did not match where they go, and a signal count that double-counted the next visit.
- `npm run test:all` runs every `tests/test-*.ts` script against the local dev database and prints one pass/fail line per script.
- Local preview config (`.claude/launch.json`) points at this checkout and forces the local database.
- Playwright smoke spec matches the current login page (tabs are links).
- Baseline recorded before any hardening work: typecheck clean; 12 of 14 test scripts pass (`test-clinical.ts` fails 2 diabetes cases, `test-report-analyzer.ts` fails 5 report cases); Playwright 9 of 9 after the selector fix.
