/**
 * Client for the imaging inference sidecar (ml/serve_imaging/app.py).
 *
 * The sidecar runs the TorchScript models. Every answer carries the SHA-256 of
 * the artifact that produced it, and it must equal the hash of the artifact
 * that was evaluated on the held-out set. A different file, a missing service
 * or a refused model all end the same way: ModelUnavailableError, never a
 * substitute score.
 */
import { imagingEvaluation } from "../evaluation.js";
import { ModelUnavailableError } from "../errors.js";

export type SidecarPrediction = {
  positiveProbability: number;
  predictedClass: number;
  threshold: number;
  backbone: string | null;
  modelSha256: string | null;
  mode: string;
};

const TIMEOUT_MS = 12_000;

function sidecarUrl(): string | null {
  const url = (process.env.IMAGING_ML_URL || "").trim().replace(/\/$/, "");
  return url || null;
}

export function isImagingSidecarConfigured(): boolean {
  return sidecarUrl() !== null;
}

export async function predictWithSidecar(slug: string, imageBase64: string): Promise<SidecarPrediction> {
  const base = sidecarUrl();
  if (!base) {
    throw new ModelUnavailableError(slug, "No imaging model service is configured (IMAGING_ML_URL is not set).");
  }
  const secret = process.env.IMAGING_ML_SECRET || process.env.DISEASE_ML_SECRET || "";

  let res: Response;
  try {
    res = await fetch(`${base}/v1/imaging/${encodeURIComponent(slug)}/predict`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(secret ? { "X-Disease-ML-Secret": secret } : {})
      },
      body: JSON.stringify({ imageBase64 }),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch (e) {
    const why = e instanceof Error && e.name === "TimeoutError" ? "timed out" : "could not be reached";
    throw new ModelUnavailableError(slug, `The imaging model service ${why}.`);
  }

  const body = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    positiveProbability?: number;
    predictedClass?: number;
    threshold?: number;
    backbone?: string;
    modelSha256?: string;
    mode?: string;
  };

  if (!res.ok || body.ok === false || typeof body.positiveProbability !== "number") {
    throw new ModelUnavailableError(slug, body.error || `The imaging model service answered ${res.status}.`);
  }

  const expected = imagingEvaluation(slug);
  if (expected.kind === "held-out") {
    if (!expected.artifactSha256) {
      throw new ModelUnavailableError(slug, "The evaluation record has no artifact hash, so the served model cannot be checked. Rebuild the metrics summary.");
    }
    if (body.modelSha256 !== expected.artifactSha256) {
      throw new ModelUnavailableError(
        slug,
        "The model being served is not the one that was evaluated, so its accuracy is unknown. Rebuild the metrics summary or redeploy the evaluated artifact."
      );
    }
  }

  return {
    positiveProbability: body.positiveProbability,
    predictedClass: body.predictedClass ?? (body.positiveProbability >= (body.threshold ?? 0.5) ? 1 : 0),
    threshold: body.threshold ?? 0.5,
    backbone: body.backbone ?? null,
    modelSha256: body.modelSha256 ?? null,
    mode: body.mode ?? "torch_transfer"
  };
}
