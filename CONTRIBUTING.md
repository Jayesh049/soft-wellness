# Contributing to Soft Wellness

Use a clean branch from the public repository's default branch. Keep fixtures synthetic. Never include patient data, provider keys, model weights without redistribution rights, or local environment files in a patch, test log, screenshot or demo timeline.

## Pick a check that exercises the change

For a small review on Node.js 22, install the root dependencies in a fresh checkout and generate the Prisma client.

```bash
npm ci --ignore-scripts
npx prisma generate
npm run typecheck
npm run demo:mcp -- --smoke
node --import tsx tests/test-mcp-demo.ts
```

The smoke test checks the authenticated HTTP handshake, lists tools and reads a synthetic FHIR fixture. The regression test runs the CLI in a temporary directory with no developer configuration. It compares discovery with the README, and checks that production mode and production database selection are refused. Both checks run without model providers. See [local setup](README.md#run-it-locally) for the full stack.

| Change | Additional check | Evidence for review |
| --- | --- | --- |
| MCP tool | Check both the schema and handler, including missing context and permissions | Show a synthetic success case and an expected refusal. Update the README count if registration changes. |
| Parser or report rules | Run `npm run test:report-accuracy`, `npm run test:report-analyzer` and the [corpus checks](README.md#test-it) in a disposable development checkout | Report the split, affected domain, before and after counts, and a failing layout. Keep generated files out of unrelated changes. |
| Imaging | Fetch Git LFS artifacts, then run `npm run imaging:summary:check` and the Python tests | Include the model card, holdout protocol, comparison baselines, artifact identity, known limitations and refusal reason. |
| Frontend | Run lint, type checks and the applicable browser specs against local synthetic data | Include keyboard and narrow-screen checks, network failure and an unavailable model. |
| Local Compose | Follow the [Compose checks](README.md#local-docker-compose) | Verify that the imaging service runs as the imaging user and the separate training job stays off. |

## Before review

Describe the behavior that changed and any trade-off. List commands you actually ran, failures, skipped checks and remaining dependencies. Keep changes small enough to revert independently. Mark results from synthetic reports as implementation checks. Do not claim clinical validation or independent evaluation.

For sensitive findings use the [private reporting instructions](SECURITY.md#reporting-a-vulnerability). Keep details out of public issues.
