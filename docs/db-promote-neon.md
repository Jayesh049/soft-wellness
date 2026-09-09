# DEV → Neon production data promote (A→Z)

Copy **every application row** from `DATABASE_URL_DEV` into `DATABASE_URL_PRODUCTION` (Neon), after schema is in sync.

This is a full mirror (wipe target app tables, then insert), not a merge and not a re-seed.

## Prerequisites

1. Root `.env` has both URLs:

   ```env
   DATABASE_URL_DEV=postgresql://…          # source (local / prisma.dev / staging)
   DATABASE_URL_PRODUCTION=postgresql://…   # Neon target
   ```

2. Neon project exists and the connection string includes `sslmode=require`.
3. Repo dependencies installed (`npm install`) so Prisma 6 CLI is available locally.
4. You accept that **Neon app data will be wiped** before import.
5. Local DEV must already have every table the schema expects (if promote reports missing tables/columns on Neon after migrate, pull latest migrations — e.g. `20260907183000_missing_soft_wellness_tables`, `20260907190000_platform_schema_drift_columns` — and re-run).

Schema history table `_prisma_migrations` is **not** copied as rows; it is applied via `prisma migrate deploy` on the production URL.

## Commands

```powershell
# A–E dry-run: connect both DBs, print counts, no writes
npm run db:promote:neon:dry

# Real promote (requires explicit confirm)
npm run db:promote:neon -- --confirm-promote
```

Without `--confirm-promote`, the real script exits without writing.

If dry-run reports **MISSING** tables on Neon, that is expected on a fresh project — schema is applied in phase **B** during the real promote (`prisma migrate deploy`). You do not need to migrate Neon by hand first.

## Phases (A→Z)

| Phase | What happens |
|-------|----------------|
| **A Preflight** | Both URLs required; source ≠ target; print redacted hosts; Neon wake retries |
| **B Schema sync** | `prisma migrate deploy` against **production only** |
| **C Wipe** | `deleteMany` on all app models in reverse FK order |
| **D Copy** | Batched `createMany` (500 rows) in forward FK order, preserving primary keys |
| **E Verify** | Per-model `count()` must match; non-zero exit on mismatch |
| **F Cutover** | Point the host at Neon and smoke-test (below) |
| **G Rollback** | Use Neon PITR / branch restore, or re-run promote from a known-good DEV |

Implementation: [`scripts/promote-data-to-neon.ts`](../scripts/promote-data-to-neon.ts).

## What is copied

All Prisma models listed in the script (~47), including:

- Soft Wellness platform (users, doctors, patients, consults, messages, billing, reminders, journal, health records)
- Care catalog (hospitals, medical doctors, education tips)
- RAG / disease knowledge / lab reference ranges / report corpus
- Desk prop catalog and daily scenes

**Not copied:** `_prisma_migrations` (handled by migrate deploy), filesystem blobs outside the DB (e.g. desk image files under `public/` — only DB paths/metadata move).

## Large tables

RAG chunks (embeddings in `Json`), hospital catalogs, and report corpus rows can take several minutes. Neon free tier may cold-start; the script retries `SELECT 1` with backoff.

## F — Cutover checklist

1. In Render (or your host), set `DATABASE_URL` to the same Neon string as `DATABASE_URL_PRODUCTION`.
2. Redeploy / restart so the app picks up the URL (`prisma migrate deploy` on container start is fine; schema should already match).
3. Smoke:

   ```powershell
   BASE_URL=https://<your-service>.onrender.com npm run smoke:health
   ```

4. Optional local check against Neon:

   ```env
   USE_PRODUCTION_DB=1
   ```

   Then run the app carefully — this writes to production.

## G — Rollback

- Prefer Neon **point-in-time restore** or a pre-promote **branch** if you created one.
- Or fix DEV and re-run `npm run db:promote:neon -- --confirm-promote`.
- The script never deletes or modifies DEV data.

## Safety

- `--confirm-promote` required for writes
- Refuses identical source/target identity
- Dry-run available first
- Verification fails the process if any model count differs

## Related

- Schema-only deploy: `npm run db:migrate:deploy` (uses env override; local usually hits DEV)
- Fresh empty Neon + seeds only: see [prisma/README-POSTGRES.md](../prisma/README-POSTGRES.md) — that does **not** move existing user/consult/RAG data
