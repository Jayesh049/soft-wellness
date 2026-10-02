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
| AI-01 | high | Imaging accuracy shown in the UI often belongs to a model that is not the one answering; stubs return fake predictions; `metrics-summary.json` is hand-edited | audit | fixed, Phase 2 (summary generated from the held-out evaluation with the artifact hash; the sidecar is the only predictor and reports its hash; stubs removed; `503 model_unavailable` otherwise) |
| AI-02 | medium | Rule-based diseases show "1.0 accuracy" from 1 or 2 hand-written fixtures | audit | fixed, Phase 2 (labelled rule-based; implementation tests shown instead) |
| AI-03 | medium | `tests/test-clinical.ts` fails 2 diabetes cases; `tests/test-report-analyzer.ts` fails 5 report cases | baseline | clinical cases fixed, Phase 2 (expectations were from the retired synthetic model); report cases open, Phase 5 |
| AI-04 | medium | `ENV IMAGING_SHOW_ALL=1` removal changes nothing: the strict imaging gate is off by default | review | fixed, Phase 2 (the gate is now the generated `servable` flag; `IMAGING_SERVE_UNVALIDATED=1` is the only override, research use only) |
| AI-05 | high | Tuberculosis imaging model: image metadata alone reaches 99.7%, so the model has learned the data source, not the disease; cataract and glaucoma are confounded the same way | evaluation | not served, Phase 2; retraining on single-source data is Phase 4 |
| AI-06 | medium | Tuberculosis card showed an AUC of 1.00 from a text classifier trained on one paper about anti-TB compounds; the report analyzer also used it | audit | fixed, Phase 2 (model removed; reports fall back to the keyword lexicon) |
| AI-07 | medium | Formulas filled missing inputs with assumed values (age 55, cholesterol 200, HbA1c 5.7, creatinine 1.1) and lab reports fed them partial data | audit | fixed, Phase 2 (required inputs are validation errors; the report bridge skips a formula it cannot feed and lists the gap) |
| AI-08 | medium | Diabetes used a logistic regression trained on data generated by a rule, scored 0.806 on that synthetic set | audit | fixed, Phase 2 (ADA 2024 thresholds) |
| AI-09 | low | Breast model was labelled mammography; its training data is ultrasound | audit | fixed, Phase 2 |
| AI-10 | high | The summary's freshness check compared a file modification time, so it failed on every fresh checkout and CI could never pass | review | fixed, Phase 2 (`eval_imaging.py` writes `evaluatedAt`; the check compares content) |
| AI-11 | high | Held-out metrics were not bound to the artifact they scored: a retrained model inherited the old accuracy and the new hash | review | fixed, Phase 2 (`metrics.json` records `artifactSha256`; a mismatch is "not evaluated", not served) |
| AI-12 | high | Image results used fixed 0.33/0.66 risk bands while the classification used the model's threshold, so a positive alzheimers finding at p=0.25 read "low risk, 75% confidence" | review | fixed, Phase 2 (`imagingBands`) |
| AI-13 | medium | Pneumonia was served at 95.6% although the training-set check found its classes separable by image geometry; the builder only read the held-out verdict | review | fixed, Phase 2 (worse of the two verdicts; pneumonia not served) |
| AI-14 | medium | Liver: supplying the fibrosis inputs could turn an ALT of 150 into "normal liver function"; the enzyme threshold (40) disagreed with the report reader's (56/48); the form had no diabetes field although the published score has a diabetes term | review | fixed, Phase 2 |
| AI-15 | medium | `heart-disease` showed "rule tests 1/1" from a report case that never ran Framingham; report cases and formula cases were mixed in one count | review | fixed, Phase 2 (formula cases added; counts cover formula cases only; CI diffs the committed counts) |
| AI-16 | low | Stroke labelled a smoking-inflated total as "CHA₂DS₂-VASc" and banded on it; kidney `proteinuria` only accepted boolean true; heart classification and band could disagree when chest pain was supplied; non-positive HDL/cholesterol/BP produced NaN or 100% risk | review | fixed, Phase 2 |
| AI-17 | low | Sidecar hash check was skipped when the record had no hash; the sidecar's `/models` listing was unauthenticated, quoted the accuracy of unserved models, re-hashed every artifact per call and ignored the evaluated hash | review | fixed, Phase 2 |
| AI-18 | low | Under the research override an invalid model's rationale quoted its held-out accuracy without the leakage caveat | review | fixed, Phase 2 |
| AI-19 | low | Lab-report formula gaps were computed but never reached the reader | review | fixed, Phase 2 (`formulaGaps` and a note per skipped formula) |
| FE-06 | medium | Trust Center, hub, ML setup and token pages still told users to set `HF_API_TOKEN` or run the sklearn trainer for imaging; the Test Lab presented training-pool images as the held-out test set; the frontend invented a metadata-leakage reason for every unserved model and ignored the builder's note | review | fixed, Phase 2 |
| FE-07 | low | A disease page whose model is not served still offered run buttons, auto-ran Test Lab deep links into a 503 and offered "Try again" on a deterministic 503 | review | fixed, Phase 2 |
| FE-08 | medium | The staged example images were stale: the lung cancer page (a histopathology tile model) offered chest X-rays, and the model scored one as "carcinoma, medium risk" | bug hunt | fixed, Phase 2 (all 12 sets restaged from the current training pools and labelled as examples; staging from the labelled held-out set is Phase 4) |
| OPS-10 | medium | CI e2e (`scripts/test-medical-hub.mjs`) still expected 200s from the deleted stub, HF and TB-text paths and from rules that now require inputs; it also required trained RAG data and a live LLM that a fresh database and CI do not have | review | fixed, Phase 2 (contract updated; missing trained data or LLM output is a visible SKIP unless `REQUIRE_SEEDED=1`) |
| BE-11 | medium | `GET /api/ayurveda/yoga` answers 500 ("Model output did not contain JSON") whenever the free LLM returns prose, and has no deterministic fallback when no LLM key is configured | bug hunt | open, Phase 3c (LLM output validation and a corpus-only fallback) |
| OPS-11 | medium | API image shipped 320 MB of `ml/artifacts`, `ml/scripts` and an optional Python runtime for a spawn path that no longer exists; the training pipeline never rebuilt the summary, so a retrain made the API refuse the served model; the trainer recreated the deleted `src/diseases/models/imaging` | review | fixed, Phase 2 |
| OPS-12 | low | `clinical-fidelity-meta.json` was resolved next to the compiled file, so the Docker build reported "tests have not been run" for every rule | review | fixed, Phase 2 |
| DOC-01 | low | `scripts/generate-ml-report.ts` and `generate-project-overview.*` still describe the diabetes logistic regression, the TB sklearn classifier and `train:diabetes` / `train:tb2-ml` | review | open, Phase 6 (docs rewrite) |

## Operational items only the owner can do

- Rotate the Gemini, Groq and database credentials that appear in git history; take the old Render deployment offline.
- Check the production database for `dr.ananya@`, `dr.vikram@` and `dr.meera@softwellness.test` and delete or reset them.
- Move the checkout off OneDrive. OneDrive damaged `frontend/node_modules` twice during Phase 1 (a stale Turbopack cache broke `/login`, and a missing Next internal file broke `next build`).
