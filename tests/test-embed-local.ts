/**
 * Local embeddings (RAG_EMBEDDING_PROVIDER=local) stay in the embedding space of
 * the stored corpus. data/corpus-index was embedded with @xenova/transformers 2.x;
 * src/rag/embed.ts pins the 8-bit weights and the 2.x accent stripping so that
 * @huggingface/transformers 4.x reproduces those vectors. Also checks that
 * concurrent first calls share one model load and that a failed load is retried.
 * Never downloads anything: skips when the model is not in the local cache.
 * Run:  npx tsx tests/test-embed-local.ts
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { env } from "@huggingface/transformers";

let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log(`  ok    ${msg}`);
  else {
    failed++;
    console.log(`  FAIL  ${msg}`);
  }
}

const MODEL = "Xenova/all-MiniLM-L6-v2";

const { embedText } = await import("../src/rag/embed.js");
// The env loader re-applies .env when app modules load, so these are set after the import.
process.env.RAG_EMBEDDING_PROVIDER = "local";
env.allowRemoteModels = false;

const overridden = process.env.RAG_LOCAL_EMBED_MODEL?.trim();
if (overridden && overridden !== MODEL) {
  console.log(`SKIP  RAG_LOCAL_EMBED_MODEL=${overridden}; the stored corpus was embedded with ${MODEL}`);
  process.exit(0);
}
const modelDir = path.join(process.env.TRANSFORMERS_CACHE_DIR?.trim() || env.cacheDir || "", ...MODEL.split("/"));
const cached = ["config.json", "tokenizer.json", path.join("onnx", "model_quantized.onnx")].every((file) =>
  fs.existsSync(path.join(modelDir, file))
);
if (!cached) {
  console.log(`SKIP  ${MODEL} (8-bit) is not cached in ${modelDir}; one local embedding with network access fetches it`);
  process.exit(0);
}

// Count ONNX sessions through the runtime instance Transformers.js itself loads.
const fromTransformers = createRequire(createRequire(import.meta.url).resolve("@huggingface/transformers"));
const { InferenceSession } = fromTransformers("onnxruntime-node") as {
  InferenceSession: { create: (...args: unknown[]) => Promise<unknown> };
};
const createSession = InferenceSession.create.bind(InferenceSession);
let sessions = 0;
let failNextLoad = false;
InferenceSession.create = (...args: unknown[]) => {
  sessions++;
  if (failNextLoad) {
    failNextLoad = false;
    return Promise.reject(new Error("injected load failure"));
  }
  return createSession(...args);
};

console.log("model loading");
{
  failNextLoad = true;
  let message = "";
  try {
    await embedText("a first load that fails");
  } catch (e) {
    message = (e as Error).message;
  }
  check(message.includes("injected load failure"), "a failed model load reaches the caller");

  const before = sessions;
  let vectors: number[][] = [];
  let retryError = "";
  try {
    vectors = await Promise.all(["fasting glucose", "blood pressure", "vata dosha"].map((t) => embedText(t)));
  } catch (e) {
    retryError = (e as Error).message;
  }
  check(!retryError, `the next calls load the model again${retryError ? ` (got: ${retryError})` : ""}`);
  if (retryError) {
    console.log("\n1 check(s) failed; the parity checks need a loaded model");
    process.exit(1);
  }
  check(sessions - before === 1, `three concurrent first calls after it share one new load (sessions: ${sessions - before})`);
  check(vectors.length === 3 && vectors.every((v) => v.length === 384), "vectors have 384 dimensions");
}

console.log("\nstored corpus parity");
{
  // Each stored chunk, embedded again now, must land on its stored vector. English
  // prose, and Sanskrit in Devanagari: the 4.x accent stripping moved the latter to
  // 0.59 to 0.98, and the 4.x fp32 default weights to 0.976 to 0.991.
  const MIN_COSINE = 0.993;
  const store = path.join(process.cwd(), "data", "corpus-index", "ayurveda");
  for (const sourceId of ["antiquity_hindoo_medicine_royle_1837", "ashtanga_hridaya_sanskrit_kunte_1891"]) {
    const infoFile = path.join(store, `${sourceId}.info.json`);
    if (!fs.existsSync(infoFile)) {
      check(false, `${sourceId} is in the file store`);
      continue;
    }
    const { dims } = JSON.parse(fs.readFileSync(infoFile, "utf8")) as { dims: number };
    if (dims !== 384) {
      console.log(`  skip  ${sourceId} is stored with ${dims} dimensions, not the local model's 384`);
      continue;
    }
    const lines = fs.readFileSync(path.join(store, `${sourceId}.jsonl`), "utf8").split("\n").filter(Boolean);
    const bin = fs.readFileSync(path.join(store, `${sourceId}.emb.bin`));
    const stored = new Float32Array(bin.buffer, bin.byteOffset, bin.byteLength / 4);
    const n = Math.min(lines.length, Math.floor(stored.length / dims));
    let worst = 1;
    for (const i of [0, 1, 2, Math.floor(n / 3), Math.floor(n / 2), n - 1]) {
      const { content } = JSON.parse(lines[i]!) as { content: string };
      const fresh = await embedText(content, { purpose: "corpus" });
      const old = stored.subarray(i * dims, (i + 1) * dims);
      let dot = 0;
      let norm = 0;
      for (let k = 0; k < dims; k++) {
        dot += fresh[k]! * old[k]!;
        norm += old[k]! * old[k]!;
      }
      worst = Math.min(worst, dot / Math.sqrt(norm));
    }
    check(worst >= MIN_COSINE, `${sourceId}: re-embedded chunks match their stored vectors (lowest cosine ${worst.toFixed(4)})`);
  }
}

console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
