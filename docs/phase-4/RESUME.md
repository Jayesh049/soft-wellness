# Phase 4 resume guide

Last updated: 2026-10-15; status line updated 2026-10-29. Branch: `ui-redesign`. This file lets any session pick Phase 4 up exactly where it stands. Read it top to bottom before touching anything.

Status (2026-10-29): Phase 4 is done. The docs, the full gate, the logs and the one commit that section 1 lists as remaining went in as ebc1b1da (2026-10-17), and Phases 5 and 6 from section 8 are done as well (CHANGELOG.md). What stays open from this file: the three deferred trainings (new skin cancer, pneumonia, tuberculosis) and the user to-do list in section 7.

Phase 4 is the imaging retraining phase: withdraw dishonest models, rebuild every dataset from a single trusted source, retrain on fixed settings, and serve a model only when it honestly beats the strongest non-disease shortcut. The guiding rule from the user is honest numbers, never faked accuracy.

---

## 1. The decision in force: WRAP

On 2026-10-15 the user chose to **finish Phase 4 with what is already trained**, rather than keep training on this machine. The remaining three untrained models (new skin cancer, pneumonia, tuberculosis) are documented as **data-ready, training deferred**, with their checkpoints saved so they can resume later.

So the remaining work is not more training. It is: write the docs, run the full gate, compile the logs, and make one commit.

---

## 2. The one blocker: disk

The repository and user profile live on drive C. Training scratch made C swing down to about 60 MB free at its worst. After training stopped it recovered to about 10 GB, which is enough to run the gate and commit, but it is fragile.

The baseline hog is Cursor's history file, about 69 GB:

```
%APPDATA%\Cursor\User\globalStorage\state.vscdb
```

This is the user's own application data. Do not touch it. The user clears Cursor history or cache to get stable headroom. Check free space before any heavy step and keep at least 2 GB free:

```bash
powershell -NoProfile -Command "[math]::Round((Get-PSDrive C).Free/1GB,2)"
```

---

## 3. Model status

Served means the app answers with it; it passed every gate condition including beating its shortcut bar. Numbers are hold-out AUROC and hold-out image count.

| Disease | State | n | AUROC | Notes |
|---|---|---|---|---|
| Breast cancer | Served | 373 | 0.8846 | Rebuilt data |
| Brain tumour | Served | 1489 | 0.9837 | Glioma on FLAIR slices; beats the 0.938 bright-share bar |
| Lung cancer | Served | 155 | 0.9236 | Hold-out exception logged (p14+p16 merge); colour tie disclosed on the card (model lower bound 0.8644 vs colour bar 0.8663, kept served by user decision 2026-10-15) |
| Wrist fracture | Served | 678 | 0.9737 | GRAZPEDWRI-DX part 1 |
| Skin cancer (old) | Served | 320 | 0.974 | Phase 4a model on old data; stays served until the new one passes |
| Cataract | Not served | | | Fails the sharpness bar 0.9765; blurry photos score as high |
| Glaucoma | Not served | 215 | 0.8571 | Lower bound 0.784 below the 0.827 pixel bar; vessel re-crop kept the same 17 misses; user chose no second run 2026-10-15 |
| Diabetic retinopathy | Not served | | | Hold-out 362 images (131 patients) below the 640/160 minimum; not evaluated; user kept not served 2026-10-15 |
| Skin cancer (new) | Deferred | | | Data ready, bar 0.7342 (colour). Checkpoint at epoch 5 of 12 |
| Pneumonia | Deferred | | | Data ready, bar 0.8644 (border+histogram, high). Checkpoint at epoch 3 |
| Tuberculosis | Deferred | | | Data ready, bar 0.9202 (sharpness, high). Not started |
| Alzheimer's | No model | | | Blocked: the user must submit the OASIS access request |
| COVID-19 | No model | | | By decision, no model |

---

## 4. To finish the wrap (do this once disk is stable)

Run from the repo root unless noted. Always `export PATH="/c/Program Files/nodejs:$PATH"` before node/npm/npx (Node 14 is first on PATH otherwise). Always `USE_PRODUCTION_DB=0`.

### 4.1 Bring the servers up
```bash
# if the local DB is wedged (P1001 or a prisma self-update error), clear its temp first:
rm -rf "$(cygpath "$LOCALAPPDATA")/Temp/@prisma"
USE_PRODUCTION_DB=0 npm run db:dev:restart
```
Then start backend and sidecar (hidden), and wait for readiness:
```
.tools\start-backend.cmd    (serves http://127.0.0.1:3333/api/ready)
.tools\start-sidecar.cmd    (serves http://127.0.0.1:8091/health)
```

### 4.2 Write the Phase 4 docs
- `docs/phase-4/datasets/<slug>.md` dataset cards for every disease, measured numbers only, no model accuracy (model numbers live in `docs/model-cards/`). Mark skin-new, pneumonia and tuberculosis as data-ready, training deferred; alzheimers and covid-19 as stopped.
- A "What happened" paragraph per slug appended to `docs/phase-4/dataset-plan.md`.
- CHANGELOG entries: "## Phase 4b: datasets rebuilt" and "## Phase 4c: retrained, evaluated, served", each above the 4a entry. List every model, served or not and why, with n, AUROC, interval and the counted bar.
- `docs/hardening/FINDINGS.md` rows continuing the ID series. Edit whole rows by splitting lines; never run a regex across the file. It must still start with `# Hardening findings`.
- `docs/model-cards/README.md` must index every card (it is regenerated by `write_model_card.py`).

### 4.3 Full gate (every check must pass or be a known skip)
```bash
python ml/scripts/build_metrics_summary.py --check
cd ml && python -m pytest -q
# back at repo root:
npm run typecheck
npx tsx tests/test-evaluation.ts
USE_PRODUCTION_DB=0 npx tsx tests/test-predict-honesty.ts
BASE_URL=http://127.0.0.1:3333 IMAGING_EXPECT_SERVED=1 USE_PRODUCTION_DB=0 node scripts/test-medical-hub.mjs
cd frontend && E2E_REQUIRE_BACKEND=1 USE_PRODUCTION_DB=0 npx playwright test --reporter=line
```
Known acceptable skips: the two Medical Hub skips (RAG question bank not indexed; Ayurveda yoga curated fallback) and `tests/test-report-analyzer.ts` (Phase 5 work). For each served slug, confirm `POST /api/diseases/<slug>/predict` on its staged positive-1 and negative-1 returns the probability in `data/imaging-test/<slug>/predictions.csv` and the evaluated artifact hash.

### 4.4 Compile the logs the user asked for
Every command and source is in `.tools/phase4-log/*.md` (and `.tools/welcome-log/*.md` for the home page). Compile them into a single `PHASE-4-COMMANDS-AND-SOURCES.md` the way `PHASE-4A-COMMANDS-AND-SOURCES.md` was made (`node scratchpad/compile_log.cjs .tools/phase4-log`). Send it to the user.

### 4.5 One commit
Stage Phase 4 plus the home page repaint. Exclude `.cursor/` and `docs/career/`.
```bash
git add -A -- . ':!.cursor' ':!docs/career'
```
Before committing, scan the staged diff for secrets, for the user or organisation folder name, and for em dashes (there must be zero). **Include `.gitattributes`** so the served model files stay in Git LFS (the lung promotion removed its LFS exemption line, so confirm `.gitattributes` is tracked and the `*.torchscript` filter is `lfs`). Commit message ends with the attribution line the session reminder gives at commit time (it changes; use the current one, do not hardcode).

---

## 5. To resume a deferred model later (optional, not part of the wrap)

The whole Phase 4c finishing workflow can be resumed from cache; completed agents replay instantly. The script lives in Claude's projects folder for this repository (the folder under `%USERPROFILE%\.claude\projects\` named after the repository path), in session `76493d14-903a-4ad1-a95a-7b887e429993`. Find its full path with `Get-ChildItem "$env:USERPROFILE\.claude\projects" -Recurse -Filter phase-4-finish-data-and-training-wf_a4eb9c94-920.js`, then pass that path:
```
Workflow({ scriptPath: "<full path printed above>", resumeFromRunId: "wf_a4eb9c94-920" })
```

Or resume one training by hand. The ledger (`ml/datasets/training-runs.jsonl`) holds an open, unfinished run for pneumonia; continue it, do NOT start a new run id:
```bash
# checkpoints (per-epoch, outside the repo):
#   %LOCALAPPDATA%\soft-wellness-train\pneumonia\train-checkpoint.pt   (epoch 3)
#   %LOCALAPPDATA%\soft-wellness-train\skin-cancer\train-checkpoint.pt (epoch 5)
export PATH="/c/Program Files/nodejs:$PATH"
python ml/scripts/train_imaging_transfer.py --slug pneumonia --layout split --resume
```
A training run is killed whenever free memory drops below 1 GB (a guard protects the machine). The user's own programs (WSL/vmmem, Node, two Java processes, Cursor) hold most of the RAM, so a big training needs them closed or it keeps stalling. Train one model at a time; never two at once on this machine.

After a deferred model trains: evaluate once (`eval_imaging.py --staged --slug <slug>`), gate (`check_staged_gate.py --slug <slug>`), write the card, and promote only if it clears its bar (`promote_staged_model.py <slug>`), then restart the sidecar and verify a live prediction equals `predictions.csv`. The hold-out is used once per run and never for any choice.

---

## 6. Standing constraints (do not break)

- Never fake accuracy. A model is served only when the lower bound of its hold-out AUROC interval (the lower of the image and cluster bootstrap) beats the strongest model-visible non-disease baseline, plus every other gate condition.
- Never edit `USE_PRODUCTION_DB` in `.env`/`.env.local`; always run with `USE_PRODUCTION_DB=0`.
- Never commit `.cursor/` or `docs/career/*`.
- No em dashes anywhere (code, UI, docs, commits).
- Never show or commit OASIS or NLM Shenzhen source images.
- Do not copy or modify `%USERPROFILE%\landingpage` (proprietary, reference only).
- Downloads only from the approved plan sources; never upload anything; data lives outside OneDrive in `C:\SoftWellnessData`.
- Do not change system settings (pagefile, PATH) and do not touch Cursor's state file.
- Legal steps, key rotation, taking Render offline and the repo move stay with the user.
- Another Claude session sometimes commits to this same tree; before committing run `git status` and `git log -3` and stage only Phase 4 files. If files vanish, check `git stash list` and `git ls-tree stash@{n}^3` before anything else.

---

## 7. User to-do list (only the user can do these)

- **Free disk:** clear Cursor's 69 GB history/cache so C has stable headroom.
- **Alzheimer's:** submit the OASIS access request so that model can be built.
- **Production:** run `prisma migrate deploy`, then redeploy Render and Vercel.
- **Config:** `GROQ_MODEL` in `.env` names a model Groq retired; the Neon Ayurveda project is over quota.
- **Test accounts:** decide whether to delete the 16 `pw_*@example.com` accounts in production (`.tools/cleanup-test-accounts.ts --delete 16`).
- For a long unattended run, keep the laptop plugged in with the lid open; a closed lid or manual sleep pauses training.

---

## 8. After Phase 4

- Small items open from earlier phases: DigiLocker return page shows raw JSON; REST consult messages have no length cap; invoices lack a uniqueness key; sign-up reveals whether an email is registered; TRUST_PROXY behind Vercel.
- Phase 5: lab-report correctness (fixes `tests/test-report-analyzer.ts`).
- Phase 6: portfolio proof (frontend ESLint, CI, five Playwright journeys with axe, README/SECURITY/THREAT_MODEL/DISCLAIMER, architecture diagram, honest ML report).

---

## 9. Key paths

- Per-slug configs: `ml/datasets/<slug>.json`; task wording `ml/datasets/task-wording.json`; fixed settings `ml/datasets/training-settings.json` (never change its numbers); ledger `ml/datasets/training-runs.jsonl` (append only).
- Data root: `C:\SoftWellnessData\imaging\<slug>\` (images, manifest.csv, split.csv, checks\, source.json).
- Staging: `ml/artifacts/imaging-staging/<slug>/`; served: `ml/artifacts/imaging/<slug>/`; tracked outputs: `data/imaging-test/<slug>/` and `data/imaging-test/metrics-summary.json`.
- Model cards: `docs/model-cards/<slug>.md`. Command/source logs: `.tools/phase4-log/` (coordinator.md is the running journal).
- Scripts: `compute_baselines.py`, `train_imaging_transfer.py`, `eval_imaging.py`, `check_staged_gate.py`, `write_model_card.py`, `promote_staged_model.py`, `build_metrics_summary.py` (all under `ml/scripts/`).
