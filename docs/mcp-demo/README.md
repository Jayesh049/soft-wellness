# MCP end-to-end demo

A live, automated walkthrough of the whole MCP integration — **MCP client → transport → MCP server → `handleToolCall` → tool → source** — captured step by step.

## Run it

```bash
npm run demo:mcp:all
# = npm run demo:mcp   (drive the real server, write timeline.json)
#   npm run demo:mcp:render  (build index.html from the timeline)
```

Then open **`index.html`** in a browser. It auto-plays each step with the real request/response and a PASS / DEGRADED / FAIL badge. To make a shareable `.mp4`, screen-record the page (ffmpeg/headless aren't required) or host this folder on GitHub Pages.

## What it verifies

| Step | Layer | Tool |
|---|---|---|
| Boot + connect | client → transport → server (`initialize`) | — |
| List | server (`ListTools`) | — |
| Detect | handleToolCall → tool → source | `disease_brain_tumor_pipeline` |
| Report | handleToolCall → tool → source | `analyze_patient_report_pdf` |
| Care plan | handleToolCall → tool → source | `care_plan_for_disease` |
| Ayurveda RAG | handleToolCall → tool → source | `suggest_ayurveda_yoga` |
| Manual flow | handleToolCall → tool → source | `manual_q4_health_report_outline` |
| Web RAG | handleToolCall → tool → source | `ask_web_rag` |
| 🟣 Assistant | handleToolCall → tool → **Claude Haiku** | `ask_medical_assistant` |
| SHARP care-gap | client (FHIR headers) → server | `get_patient_facts` |

- **PASS** = the MCP round-trip returned a valid result.
- **DEGRADED** = the round-trip worked but a downstream dependency (Postgres for RAG, the demo FHIR URL) wasn't available — graceful degradation, not an MCP failure.
- The assistant step shows `provider: "anthropic"` once `ANTHROPIC_API_KEY` is set (else `groq`/`gemini`, else a templated fallback).

## Files

- `timeline.json` — the captured run (generated).
- `index.html` — the auto-playing player (generated).

Generators: `scripts/mcp-e2e-demo.mjs`, `scripts/render-mcp-demo.mjs`. Educational/demo only — synthetic data, not medical advice.
