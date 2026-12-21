# Soft Wellness · MCP tools for health education

Soft Wellness gives a web app and an AI agent access to the same report parser, retrieval tools and imaging checks. Our team built it to demonstrate how software can explain when a result is unavailable. A reviewer can connect a real MCP client, read a synthetic record and inspect why some imaging tasks stay unavailable.

**For education and demonstration only.** Use synthetic data. This project has no clinical validation or regulatory approval. It cannot diagnose disease or guide treatment. Read the [disclaimer](DISCLAIMER.md) and [security policy](SECURITY.md) before running it.

[Run the local demo](#try-the-mcp-server) · [Architecture](#architecture) · [Evaluation results](#measured-results) · [Model cards](docs/model-cards/README.md) · [CI](https://github.com/Jayesh049/soft-wellness/actions/workflows/ci.yml) · [Contributing](CONTRIBUTING.md)

![Health Journal body map showing synthetic lab results](docs/assets/health-journal-body-map.png)

## Try the MCP server

Use Node.js 22, npm and a Bash shell in a clean checkout. Skip the large model downloads for this test. This small test starts a server on loopback with a temporary, non-admin key. It needs no personal API key, running database, model weights or cloud account.

```bash
GIT_LFS_SKIP_SMUDGE=1 git clone --depth 1 https://github.com/Jayesh049/soft-wellness.git
cd soft-wellness
npm ci --ignore-scripts
npx prisma generate
npm run demo:mcp -- --smoke
```

Expect an authenticated handshake, **37 registered tools** and a successful read of synthetic FHIR fixture `p001` in a second session. The server advertises 17 fixed tools plus one for each of [20 disease entries](src/diseases/registry.ts). Availability depends on the caller's role, service configuration and evaluation status. Listing a tool alone cannot prove it works.

The smoke test skips the optional integrations and leaves the demo timeline untouched. After [local setup](#run-it-locally), `npm run demo:mcp` also exercises optional tools. It may contact configured providers, incur costs and write response excerpts to `docs/mcp-demo/timeline.json`. Review any **DEGRADED** step, even if the command exits successfully. Keep the timeline local.

## What to inspect

| Question | Evidence | Boundary |
| --- | --- | --- |
| What can an agent call? | [Tool definitions](src/mcp/tools.ts), [session handling](src/mcp/httpServer.ts) and [handlers](src/mcp/toolHandlers.ts) support stdio and Streamable HTTP. | The HTTP endpoint requires a configured key. The FHIR adapter reads a [synthetic fixture](src/fhir/mockStore.ts). |
| When does the system withhold a result? | The [evaluation summary](data/imaging-test/metrics-summary.json) marks five of twelve imaging tasks eligible and seven unavailable. | Two eligible tasks have material caveats. The lung model ties a colour baseline and the older skin model used a different gate. [Inspect both decisions](#imaging-models). |
| What does report testing measure? | CI defaults to 2,000 generated reports. The [scoring script](scripts/report-corpus/score.ts) checks extraction, labels and thresholds. | The generator shares reference ranges with the analyzer. These are consistency checks on synthetic inputs. [See OCR and column-layout failures](#lab-report-analyzer). |
| How does patient chat handle a red flag? | The [patient-chat handler](src/api/patientChat.ts) returns a fixed response before model calls for matched phrases. | A rule can miss a phrase. It logs the category and skips saving the chat answer. This is specific to the patient-chat path. |
| What has been tested? | Review [current workflow results](https://github.com/Jayesh049/soft-wellness/actions) and the [recorded runs](#other-recorded-runs) separately. | Local test counts belong to the dated run and include skips. They do not certify a hosted deployment. |

This project grew from SHARP-on-MCP at the Agents Assemble hackathon. The [organizer’s getting-started video](https://youtu.be/Qvs_QK4meHc) introduces the challenge. For this project, use the [local MCP demo](#try-the-mcp-server). See the [changelog](CHANGELOG.md) and [public copy notes](docs/public-copy.md) for later changes.

## Contents

1. [What it does](#what-it-does)
2. [Architecture](#architecture)
3. [Measured results](#measured-results)
4. [Run it locally](#run-it-locally)
5. [Test it](#test-it)
6. [Limitations](#limitations)
7. [More documents](#more-documents)

## What it does

| Part | What it does | Main code |
|---|---|---|
| Patients and doctors platform | Sign up and sign in with httpOnly cookie sessions, optional two-factor codes and Google sign-in. Patients get a profile, health records, reminders and history. The doctor marketplace (appointments, care team, messages, billing) is on by default; `FEATURE_MARKETPLACE=0` parks it. Payments fail closed: on a development database they run as labelled test payments and no money moves. | `src/api/doctorPlatformApi.ts`, `src/api/platformAuth.ts`, `frontend/app/platform/` |
| Medical Hub | 20 disease pages. 8 are rule-based checks. 7 follow published scores or guidelines (ADA, a Framingham-style risk formula, CKD-EPI, the NAFLD fibrosis score, ACC/AHA, CHA2DS2-VASc, STOP-BANG). The eighth, for Parkinson's, is a voice-feature heuristic that has not been validated. They are labelled rule-based, report implementation tests instead of an accuracy, and refuse a missing input instead of guessing it. 12 are imaging pages; 5 are marked eligible in the evaluation summary (see [Measured results](#measured-results)). | `src/diseases/registry.ts`, `frontend/app/(main)/hub/`, `frontend/app/(main)/diseases/` |
| Lab-report analyzer | Reads pasted text, text PDFs and scanned PDFs. The upload path has no configured page or size cap. Each PDF sent to `POST /api/report/jobs` runs as a background job: the page shows "Reading page N of M" and can cancel. Scans are read by OCR and refused when they are too unclear. Findings follow guideline thresholds (ADA, KDIGO, WHO, ATA, the Fourth Universal Definition of Myocardial Infarction). A child's report is judged against the lab's printed, age-specific ranges. | `src/report/`, `src/report/reportJobs.ts`, `frontend/components/report-analyzer/` |
| Patient chat | A fixed red-flag screen runs first, in English, Hinglish and Hindi in Devanagari (chest pain, stroke signs, severe breathlessness, collapse, unconsciousness or a seizure, heavy bleeding, vomiting or coughing blood, overdose or poisoning, bleeding in pregnancy, self-harm). A match returns a fixed response before retrieval or generation. The handler logs the red-flag category and skips saving a chat answer. Other questions go to a language model, with daily quotas and a kill switch. | `src/api/patientChat.ts`, `src/safety/redFlags.ts`, `src/llm/` |
| Imaging models | TorchScript models behind a Python sidecar. The default path checks the model against a recorded evaluation and artifact hashes. Two models are served by the owner's decision with disclosures: lung-cancer, which ties a colour baseline, and an older skin-cancer model that only passed an earlier gate (see [Measured results](#measured-results)). The API checks the SHA-256 of the file that answered. The page shows a model score from 0 to 1 with the model's threshold. It is not a probability. | `ml/serve_imaging/app.py`, `src/diseases/predictors/`, `ml/scripts/` |
| MCP server | Streamable HTTP at `/mcp` on port 3333, or stdio. HTTP is closed unless `MCP_API_KEYS` is set. Tools include care gaps, a risk table, care plans, report analysis (`analyze_patient_report_pdf`), Wikipedia-backed RAG and the manual flows q2 to q4. FHIR context can come in the tool call's `_meta` or in the headers `X-FHIR-Server-URL`, `X-FHIR-Access-Token` and `X-Patient-ID`. | `src/mcp/`, `src/index.ts`, `src/sharp/context.ts` |

## Architecture

![Architecture: the browser, the Next.js frontend, the Node API and MCP server, PostgreSQL, the imaging sidecar and outside services](docs/architecture/final.svg)

| Piece | Local port | Role |
|---|---|---|
| Next.js frontend (`frontend/`) | 3001 | Pages for patients and doctors. Every browser API call goes through its same-origin `/api` proxy. |
| Node API and MCP server (`src/`) | 3333 | REST under `/api/*`, MCP at `/mcp`, Socket.IO for consultation messages. Report jobs run in this process. |
| PostgreSQL through Prisma (`prisma/`) | local `prisma dev` server, or 5434 under Docker Compose | Accounts, sessions, consultations, payments, saved answers and the RAG corpus. |
| Imaging sidecar (`ml/serve_imaging/`) | 8091 | Serves only the TorchScript models that the gate allows. |
| Disease ML sidecar (`ml/flask_disease/`) | 8090 | Optional. Some MCP tools use it when `DISEASE_ML_URL` is set. |
| Outside services | none | Language models (Anthropic, Groq, Gemini, OpenAI, OpenRouter), each used only when its key is set. Gemini or OpenAI also make the RAG embeddings when a key is set, and a local model does otherwise. Wikipedia, Stripe and Razorpay, Google sign-in, Google Maps and OpenStreetMap's Overpass for hospital search, DigiLocker. All optional. |

## Measured results

The tables below describe project evaluations. The imaging data come from recorded predictions and the report fixtures are synthetic. The source column identifies the relevant evidence. No independent clinical validation is available.

### Imaging models

These checks describe the intended promotion process for rebuilt models. The lung and legacy skin exceptions are documented in the table below. The summary records eligibility even when no sidecar is running.

1. The model is scored once on held-out images that were never used for training, for choosing the threshold, or for stopping early.
2. The model file and its settings file on disk must be the exact files that were scored (SHA-256).
3. The leakage checks must pass: no byte-identical image in both training and hold-out, and image metadata alone must not explain the result.
4. The shortcut bar, for models trained on the rebuilt datasets: the lower end of the model's AUROC 95% interval must be above the best shortcut baseline. A shortcut baseline is a simple model trained on image facts the model can also see (brightness and contrast, sharpness or blur, framing, colour statistics). It knows nothing about the disease.

The rules are in `ml/scripts/build_metrics_summary.py` and `ml/scripts/check_staged_gate.py`, and they are described in [CHANGELOG.md](CHANGELOG.md) (Phase 4a and Phase 4c).

Marked eligible in the checked-in summary

| Task (slug) | Answering since | Hold-out images | AUROC (95% interval) | Sensitivity, specificity | Shortcut bar | Card and source |
|---|---|---|---|---|---|---|
| Benign vs malignant breast lesion, ultrasound (`breast-cancer`) | 2026-10-08 | 373 | 0.8846 (0.8473 to 0.9185) | 0.8033, 0.7769 | Passed: lower bound 0.8412 vs sharpness or blur 0.6629 | [card](docs/model-cards/breast-cancer.md), `data/imaging-test/breast-cancer/metrics.json` |
| Glioma on a FLAIR MRI slice (`brain-tumor`) | 2026-10-13 | 1,489 | 0.9837 (0.9773 to 0.9892) | 0.9428, 0.9594 | Passed: lower bound 0.9764 vs FLAIR-bright pixel share 0.9384 | [card](docs/model-cards/brain-tumor.md), `data/imaging-test/brain-tumor/metrics.json` |
| Carcinoma vs normal lung tissue, H&E slides (`lung-cancer`) | 2026-10-13 | 155 | 0.9236 (0.8644 to 0.9745) | 0.8929, 0.8605 | Passed at the gate: lower bound 0.8644 vs brightness and contrast 0.7238. A colour baseline added on 2026-10-14 reaches 0.8663, a tie within noise (margin -0.0019). The hold-out is 5 images short of the minimum of 160. The owner kept the model served with both disclosures (AI-61, open). | [card](docs/model-cards/lung-cancer.md), `data/imaging-test/lung-cancer/metrics.json` |
| Children's wrist fracture, X-ray (`bone-fracture`) | 2026-10-15 | 678 | 0.9737 (0.9631 to 0.983) | 0.8802, 0.9728 | Passed: lower bound 0.9606 vs sharpness or blur 0.6161 | [card](docs/model-cards/bone-fracture.md), `data/imaging-test/bone-fracture/metrics.json` |
| Skin lesion, older model (`skin-cancer`) | kept by the owner's decision of 2026-10-07 | 320 | 0.974 (0.9552 to 0.9879) | 0.9688, 0.8625 | Not applied. This older model passed only the earlier Phase 4a gate: hash binding, no byte-identical copies, and a leakage verdict of `bytes-signal` (compressed file size alone predicts the class, which that gate accepts). Step 1 is not established for it: its hold-out dates from before Phase 4a, and AI-32 (a hold-out used to choose models) stays open for it. It keeps serving until its replacement passes the bar. | no card; `data/imaging-test/skin-cancer/metrics.json`, CHANGELOG Phase 4a |

The AUROC interval is a stratified bootstrap over images (2,000 resamples). The bar uses the lower of that bound and a bootstrap over whole patients or cases, where one exists. Sensitivity and specificity are measured at each model's own threshold. Each card gives their intervals, the calibration and the known limits.

Withheld tasks and pending replacements

| Slug | Status | Why | Source |
|---|---|---|---|
| `cataract` | Rebuilt model trained, not served | Its AUROC lower bound (0.958) is below a sharpness or blur baseline (0.9765). A cataract blurs the view of the retina, so this bar measures part of the disease; the owner required the model to beat it anyway. The older model is not served either (leakage). | [card](docs/model-cards/cataract.md) |
| `glaucoma` | Rebuilt model trained, not served | Its AUROC lower bound (0.7842) is below an image probe baseline (0.827). No second run, by the owner's decision. The older model is not served either (leakage). | [card](docs/model-cards/glaucoma.md) |
| `diabetic-retinopathy` | Trained, never scored on its hold-out | The official hold-out is smaller than the fixed minimum, so it was not evaluated and is not served. | [card](docs/model-cards/diabetic-retinopathy.md) |
| `pneumonia` | Rebuilt data ready, training deferred | The older model is not served: its training classes separate by image geometry. | `data/imaging-test/metrics-summary.json`, CHANGELOG Phase 4c |
| `tuberculosis` | Rebuilt data ready, training not started | The older model is not served: image metadata alone reaches its accuracy. | `data/imaging-test/metrics-summary.json`, CHANGELOG Phase 4c |
| `skin-cancer` replacement | Rebuilt data ready (HAM10000), training deferred | It must beat a colour statistics baseline of 0.7342 before it replaces the older model. | CHANGELOG Phase 4c |
| `alzheimers` | Withdrawn | Its training labels were wrong. The planned new dataset needs an access request. | `data/imaging-test/metrics-summary.json`, CHANGELOG Phase 4b |
| `covid-19` | No model | The candidate dataset's licence is unclear and its negatives are undefined. | CHANGELOG Phase 4b |

The model cards are indexed in [docs/model-cards/README.md](docs/model-cards/README.md).

### Lab-report analyzer

These rows come from the Phase 5 gate (commit 5d946414, 2026-10-17). The report tests have grown since (report jobs, a stricter 15-report test and more test scripts); their newest recorded run is under [Other recorded runs](#other-recorded-runs).

| Check | Result | What it shows | Source |
|---|---|---|---|
| 15 synthetic test reports in `data/test-reports/` | 15 of 15 pass at the Phase 5 gate (5 failed when the phase started) | Each report gives its expected primary finding | `npm run test:report-analyzer`, CHANGELOG Phase 5 |
| Rule and parser checks | 76 checks | ADA, KDIGO, troponin, WHO haemoglobin and thyroid boundaries, negation, matcher guards | `npm run test:report-accuracy`, CHANGELOG Phase 5 |
| Corpus gate in CI, 2,000 generated cases | PASS. Extraction, flag, mapping and header checks at 100%. Hold-out: 302 true positives, 0 false positives, 0 false negatives | Reading and rules agree on generated text in several PDF layouts | `npm run report:score:gate`, CHANGELOG Phase 5 |
| Committed corpus, 1,000 cases | PASS. Hold-out: 153 true positives, 0 false positives, 0 false negatives | The same, on the committed file | CHANGELOG Phase 5 |
| Sample PDFs, regenerated | 16 of 16 give the same primary as their text; 281 of 281 lab rows read | The PDF path reads what the text path reads | CHANGELOG Phase 5 |
| PDFs drawn column by column | 13 of 16 same primary; 14 of 281 lab rows read | A known limit (AI-80) | CHANGELOG Phase 5, [FINDINGS](docs/hardening/FINDINGS.md) |
| 45 synthetic scans through OCR | All 15 clean 200 dpi scans accepted; every 72 dpi and every rotated scan refused at the clarity floor of 75 | The floor stops the worst scans. Some accepted scans still misread a value (TSH 6.8 read as 6, haemoglobin 9.2 as 8.2). | CHANGELOG Phase 5 |

These are synthetic reports. The corpus generator takes its normal ranges from the analyzer's own tables (`scripts/export-reference-bands.ts`), so the corpus shows that reading and rules agree with each other, not that they are clinically right. The anaemia labels share the WHO cut-off with the rule, so those figures confirm the implementation only. No accuracy on real patient reports has been measured. The 15-report test has been made stricter since that gate (exact top finding, tier, kind and every finding listed, commit 5461cb9a); its newest recorded run is in the next table.

### Other recorded runs

All from the Phase 6b verification run at commit bf97f25e (2026-10-29). The final verification table in CHANGELOG.md, under Phase 6, lists every command and its result.

| Check | Result | Source |
|---|---|---|
| Rule-based disease checks, implementation cases (`npm run eval:disease`) | 18 of 18 | CHANGELOG Phase 6b |
| Backend test scripts (`npm run test:all`) | 44 of 44 | CHANGELOG Phase 6b (the first run stopped at 43 of 44 when the local database stalled; the second run after a restart passed) |
| Lab-report tests | `test:report-analyzer` 158 passed, 0 failed; `test:report-jobs` 73; `test:report-long` 11; `test:report-accuracy` 76 | CHANGELOG Phase 6b |
| Corpus gate, 2,000 generated cases | PASS, 11 of 11 hold-out checks | CHANGELOG Phase 6b |
| Medical Hub end to end | 174 passed, 0 failed, 1 skipped (the question bank is not indexed locally) | CHANGELOG Phase 6b |
| Platform flows | 61 of 61 | CHANGELOG Phase 6b |
| Playwright | 194 passed, 0 failed, 18 skipped (17 parked-marketplace checks and 1 payments-off check), on the installed Next 16.3.8 while the lockfile pins 16.4.2 | CHANGELOG Phase 6b |
| ml tests (pytest) | 621 passed, on Python 3.14.5; CI uses 3.12, which was not run locally | CHANGELOG Phase 6b |

## Run it locally

What you need:

| Tool | Version | Notes |
|---|---|---|
| Node.js and npm | 22 | CI and the Docker images use Node 22. The frontend's Next 16 needs Node 20.9 or newer, although the root `package.json` still says 18.18 or newer. The local runs in CHANGELOG used Node 24. |
| Python | 3.12 | For the imaging sidecar and the ml tests. CI and `Dockerfile.imaging-ml` use 3.12. |
| Git LFS | any | The rebuilt imaging models are stored in Git LFS. The sidecar refuses an LFS pointer file. |
| PostgreSQL | through Prisma | The local `prisma dev` server (`npm run db:dev`) is the default for development. |

Use a fresh local development environment. Set `USE_PRODUCTION_DB=0`, leave `FORCE_DATABASE_URL` unset and confirm `NODE_ENV` is not production. Set `DATABASE_URL_DEV` explicitly to the local database. Check the resolved target before migrations or seeding.

```bash
export USE_PRODUCTION_DB=0          # bash
```

```powershell
$env:USE_PRODUCTION_DB = "0"        # PowerShell
```

1. Install.

   ```bash
   git lfs pull
   npm ci
   cd frontend && npm ci && cd ..
   ```

   Install the frontend from inside its folder: running npm install --prefix frontend from the root adds the root package to frontend/package.json.

2. Start the local database. `npm run db:dev` prints the `DATABASE_URL_DEV` line to copy into `.env`. `npm run db:dev:status` checks that it answers queries, and `npm run db:dev:restart` fixes a server that stopped answering.

   ```bash
   npm run db:dev
   ```

3. Configure. Copy `.env.example` to `.env`, and `frontend/.env.example` to `frontend/.env.local`. Never commit either file. In `.env` set at least:

   | Variable | Value |
   |---|---|
   | `JWT_SECRET` | 32 or more random characters, for example from `openssl rand -hex 32`. The server refuses to start without it. |
   | `DATABASE_URL_DEV` | The URL that `npm run db:dev` printed. |
   | `MCP_TRANSPORT` | `http`. The default is stdio. |
   | `IMAGING_ML_URL` | `http://localhost:8091`, when you run the imaging sidecar. |

   Keys for language models, payments and maps are optional. The comments in `.env.example` explain each one.

4. Prepare the database.

   ```bash
   npx prisma generate
   npm run db:migrate:deploy
   npm run db:seed
   ```

5. Confirm port 3333 is free before starting the backend. The `npm run dev` script attempts to stop any process using that port before checking the database and starting the watcher.

   ```bash
   npm run dev
   ```

   Check `http://127.0.0.1:3333/api/health` and `http://127.0.0.1:3333/api/ready`.

6. Start the imaging sidecar on port 8091 (optional). Without it, every imaging prediction answers `503 model_unavailable`.

   ```bash
   npm run imaging:setup
   python ml/serve_imaging/app.py
   ```

   It listens on 127.0.0.1:8091; `HOST` and `PORT` change that. If you set `IMAGING_ML_SECRET`, give the API and the sidecar the same value.

7. Start the frontend on port 3001, then open `http://localhost:3001`.

   ```bash
   npm run dev --prefix frontend
   ```

   On Windows, `npm run dev:frontend` does the same from the repository root.

### Local Docker Compose

After `git lfs pull`, configure a fresh local `JWT_SECRET` and set `IMAGING_ML_SECRET` for the API and sidecar together. Keep provider keys absent for a local demonstration. Inspect the effective configuration privately with `docker compose config --quiet`. The full stack publishes other development ports, so use an isolated workstation or network.

`npm run up` builds the local stack. The `imaging-ml` service explicitly selects the non-root `server` stage. The separate `imaging-train` profile selects `trainer` and stays off by default. Confirm the running service with `docker compose exec imaging-ml id -un` (expected `imaging`) and `curl -fsS http://127.0.0.1:8091/health`. Use `npm run down` to stop the stack.

### MCP transports

- Over HTTP: set `MCP_API_KEYS` and send `Authorization: Bearer <key>` to `http://localhost:3333/mcp`. Keys in `MCP_ADMIN_KEYS` may also call the corpus ingest and training tools.
- Over stdio (for example from an editor): run `npm run build`, then `MCP_TRANSPORT=stdio node dist/index.js` (in PowerShell, `$env:MCP_TRANSPORT = "stdio"` first). The server loads `.env` over the shell, but a transport set in the shell wins, so this beats `MCP_TRANSPORT=http` from step 3. `PORT` and `MCP_HTTP_PORT` must be unset in both the shell and `.env`, because either one selects HTTP.
- For local reviews, use the authenticated smoke test above. Treat stdio as a privileged local session. The web demo and external deployments can run different revisions.

## Test it

| Command | What it runs | Notes |
|---|---|---|
| `node --import tsx tests/test-mcp-demo.ts` | Authenticated discovery, synthetic fixture, README count and production guards | Local only, no model providers |
| `npm run typecheck` and `npm run typecheck:frontend` | TypeScript on both sides | |
| `npm run lint` | ESLint on the backend and scripts | The root config ignores `frontend/**` |
| `npm run lint --prefix frontend` | ESLint on the frontend (`frontend/eslint.config.mjs`, eslint-config-next with its React hooks and TypeScript rules) | 0 errors at commit 3e59148b |
| `npm run test:all` | Every `test-*.ts` script under `tests/`, `tests/security/` included, one pass or fail line each | Uses the local database; it pins `USE_PRODUCTION_DB=0` itself |
| `npm run test:report-analyzer` | The 15 synthetic reports | |
| `npm run test:report-accuracy` | The analyzer's rules and parsers | |
| `npm run report:gen-corpus -- 2000`, then `npm run report:score:gate` | The corpus gate CI runs | |
| `npm run eval:disease` | Rule-based disease cases | |
| `npm run imaging:setup:dev`, then `npm run imaging:test` | The ml tests (pytest) | Python 3.12 |
| `npm run imaging:summary:check` | Recomputes every imaging number from each `predictions.csv` and fails on any difference | Python |
| `npm run test:e2e` | Medical Hub checks and platform flows | Needs the backend running |
| `npm run playwright:install`, then `npm run test:playwright` | The Playwright browser tests in `frontend/e2e/`, one worker | Needs the backend running; Playwright starts the frontend itself |

With `E2E_REQUIRE_BACKEND=1`, Playwright fails instead of skipping when the API is down. Run `npm run test:all` and Playwright one after the other, not together: the local database can stall under load, and `npm run db:dev:restart` fixes it.

CI (`.github/workflows/ci.yml`) runs lint on both apps, typecheck, `npm audit` on production dependencies, the ml tests, the imaging summary check, the rule and report tests, the corpus gate, the Medical Hub checks and Playwright.

## Limitations

- Education only. It is not a medical device, it does not diagnose, and no regulator has approved it.
- The lab-report analyzer is tested on synthetic reports only. The corpus uses the analyzer's own ranges, so it measures consistency, not clinical accuracy.
- Most imaging datasets are narrow. Lung-cancer comes from one hospital and one microscope, and its specificity rests on 4 held-out normal-tissue patients. Breast-cancer comes from one institution and has no normal class. Bone-fracture is wrists of children and adolescents from one hospital, without casts or metal implants. Brain-tumor takes only skull-stripped, template-registered FLAIR slices, and its negatives come from glioma patients. Results on other scanners or populations are unknown.
- The evaluation summary withholds 7 of 12 imaging tasks. The lung-cancer model ties a colour baseline (AI-61). The skin-cancer model that answers is an older model that never faced the shortcut bar, and its hold-out dates from before Phase 4a (AI-32, open).
- Model scores are not probabilities. The expected calibration error of the served models runs from 0.0522 to 0.1314 (their `metrics.json` files).
- A negative imaging answer does not rule disease out. On its hold-out, the bone-fracture model missed 12% of wrist fractures (CHANGELOG Phase 4c).
- Report jobs live in memory in one API process. They end when the server restarts, and more than one API instance would need sticky sessions or a shared store. Rate limits are also counted in memory, per process.
- Accepted upload trade-off: the report routes have no size or page cap, by the owner's choice. A waiting job holds its whole PDF in memory, with no cap on how many wait or on their total size, and extraction runs on the API's main thread, so a small but highly compressed PDF can hold up other requests for seconds (`src/report/reportJobs.ts`). Other routes keep their caps.
- OCR limits: the committed model is English only (`eng.traineddata`); pages are read one at a time; a scan below a clarity of 75 is refused; PDFs drawn column by column lose most lab rows (AI-80).
- Ranking limits: a report that leads with very high stroke risk can still show diabetes first (AI-102).
- Open issues include browser storage, session controls, request limits and sidecar configuration. Review [documented findings](docs/hardening/FINDINGS.md) and the [threat model](THREAT_MODEL.md) before changing the deployment.
- DigiLocker doctor verification is wired on the server but shown as coming soon.

## More documents

| Document | What it holds |
|---|---|
| [CONTRIBUTING.md](CONTRIBUTING.md) | Local checks, fixture requirements and review policy |
| [DISCLAIMER.md](DISCLAIMER.md) | What this app is and is not, dataset licences, emergencies, privacy |
| [SECURITY.md](SECURITY.md) | How to report a vulnerability, the controls in place, known gaps and accepted trade-offs |
| [THREAT_MODEL.md](THREAT_MODEL.md) | STRIDE threats per component, with their status |
| [docs/security-hardening.md](docs/security-hardening.md) | Notes on each security hardening phase |
| [CHANGELOG.md](CHANGELOG.md) | Every phase of the hardening roadmap, with its test results |
| [docs/hardening/FINDINGS.md](docs/hardening/FINDINGS.md) | Every defect found, with its status |
| [docs/model-cards/README.md](docs/model-cards/README.md) | Model cards, one per imaging model trained on the rebuilt datasets |

## Licence

`package.json` declares the MIT licence. There is no LICENSE file in the repository yet. The datasets behind the imaging models have their own licences, and some do not allow commercial use; see [DISCLAIMER.md](DISCLAIMER.md).
