"use client";

import { PageHeader } from "../ds/PageHeader";
import { Badge, StatusBadge, type Status } from "../ds/Badge";
import { Button } from "../ds/Button";
import { Accordion } from "../ds/Accordion";
import { CodeBlock, CopyButton } from "../ds/CodeBlock";
import { Icon, type IconName } from "../ds/icons";
import { useSharedSystemHealth } from "../shell/hooks";

type Provider = {
  id: string;
  name: string;
  icon: IconName;
  envKey: string | null;
  /** Never a real value — only the key's public prefix, shown masked. */
  maskedExample: string | null;
  freeUrl: string;
  freeTier: string;
  steps: string[];
  usedFor: string;
  required: boolean;
  /** llmProvider id reported by /api/health, when this provider powers chat. */
  llmId?: string;
};

const PROVIDERS: Provider[] = [
  {
    id: "xenova",
    name: "Transformers.js (Local)",
    icon: "house",
    envKey: null,
    maskedExample: null,
    freeUrl: "https://huggingface.co/Xenova",
    freeTier: "Free, runs inside the Node.js process",
    steps: [
      "Built in, no sign-up required.",
      "The embedding model (Xenova/all-MiniLM-L6-v2, about 23 MB) downloads on first use.",
      "RAG_EMBEDDING_PROVIDER=auto (the default) uses it when no Gemini or OpenAI key is set; RAG_EMBEDDING_PROVIDER=local always uses it.",
      "Set TRANSFORMERS_CACHE_DIR to choose where the model is cached."
    ],
    usedFor: "Default embeddings for Ayurveda + Medical RAG",
    required: false
  },
  {
    id: "huggingface",
    name: "HuggingFace Inference API",
    icon: "scan-line",
    envKey: "HF_API_TOKEN",
    maskedExample: "hf_",
    freeUrl: "https://huggingface.co/settings/tokens",
    freeTier: "Free tier — ~1000 requests/day",
    steps: [
      "Go to huggingface.co → Sign up (free).",
      "Settings → Access Tokens → New token → Read.",
      "Copy the token (starts with hf_...).",
      "Add to .env: HF_API_TOKEN=hf_yourtoken",
      "Optional text fallback only. Imaging predictions never use it: they come from the TorchScript sidecar (IMAGING_ML_URL)."
    ],
    usedFor: "Optional hosted text models. Not used for imaging.",
    required: false
  },
  {
    id: "gemini",
    name: "Google Gemini",
    icon: "sparkles",
    envKey: "GEMINI_API_KEY",
    maskedExample: "AIza",
    freeUrl: "https://aistudio.google.com/app/apikey",
    freeTier: "Free tier — 15 req/min, 1M tokens/day",
    steps: [
      "Go to aistudio.google.com → Sign in with Google.",
      "Click 'Get API key' → Create API key in new project.",
      "Copy the key (starts with AIza...).",
      "Add to .env: GEMINI_API_KEY=AIzayourkey",
      "Used for Ayurveda RAG, Medical RAG synthesis, Chat."
    ],
    usedFor: "RAG synthesis, Patient chat, Yoga recommendations",
    required: false,
    llmId: "gemini"
  },
  {
    id: "groq",
    name: "Groq (Ultra-fast LLM)",
    icon: "zap",
    envKey: "GROQ_API_KEY",
    maskedExample: "gsk_",
    freeUrl: "https://console.groq.com/keys",
    freeTier: "Free tier — very generous rate limits",
    steps: [
      "Go to console.groq.com → Sign up (free).",
      "API Keys → Create API Key.",
      "Copy the key (starts with gsk_...).",
      "Add to .env: GROQ_API_KEY=gsk_yourkey",
      "Groq is the default for Patient Chat (fastest)."
    ],
    usedFor: "Patient chat (default), fast synthesis fallback",
    required: false,
    llmId: "groq"
  },
  {
    id: "openai",
    name: "OpenAI (optional)",
    icon: "brain-circuit",
    envKey: "OPENAI_API_KEY",
    maskedExample: "sk-",
    freeUrl: "https://platform.openai.com/api-keys",
    freeTier: "Paid — skip if using Gemini + Groq",
    steps: [
      "Only needed if you want GPT-4o embeddings or chat.",
      "Gemini + Groq cover all features for free.",
      "If you want: platform.openai.com → API keys → Create.",
      "Add to .env: OPENAI_API_KEY=sk-yourkey",
      "Set EMBEDDING_PROVIDER=openai to use for RAG."
    ],
    usedFor: "Alternative embeddings, GPT-4o chat (optional)",
    required: false,
    llmId: "openai"
  }
];

const MASK = "••••••••••••";

function statusFor(p: Provider): Status {
  if (p.id === "xenova") return "built-in";
  return p.required ? "recommended" : "optional";
}

export function MlApiTokens() {
  const health = useSharedSystemHealth();
  const active = health.llmProvider?.toLowerCase() ?? null;
  const activeProvider = PROVIDERS.find((p) => p.llmId && p.llmId === active) ?? null;

  return (
    <div className="ds-ml">
      <PageHeader
        eyebrow="ML Sidecar"
        title="Free API tokens"
        description="Every feature works with free-tier APIs — no credit card for HuggingFace, Gemini or Groq. Keys live only in your server’s .env file; this page never reads or shows them."
        aside={
          <Badge tone="outline" icon="lock" size="lg">
            Values are always masked
          </Badge>
        }
      />

      <div className="ds-ml__tok-top">
        <div className="ds-card ds-card--pad ds-ml__live">
          <div className="ds-eyebrow">Live from /api/health</div>
          <div className="ds-ml__live-row">
            <span className="ds-ml__live-ico" aria-hidden>
              <Icon name="bot" size={18} />
            </span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="ds-ml__live-t">Chat language model</div>
              <div className="ds-tiny">
                {health.state === "checking"
                  ? "Checking…"
                  : health.state === "offline"
                    ? "API unreachable — start the backend on :3333"
                    : activeProvider
                      ? `${activeProvider.name} is answering Patient Chat`
                      : active
                        ? `${active} is answering Patient Chat`
                        : "No language model key configured"}
              </div>
            </div>
            {health.state === "checking" ? (
              <StatusBadge status="checking" />
            ) : active ? (
              <Badge tone="success" icon="circle-check">
                Active
              </Badge>
            ) : (
              <StatusBadge status={health.state === "offline" ? "offline" : "optional"} label={health.state === "offline" ? undefined : "Not configured"} />
            )}
          </div>
        </div>
        <div className="ds-callout ds-callout--sage ds-ml__min">
          <Icon name="circle-check" size={17} />
          <div>
            <strong>Minimum setup for full functionality:</strong> the imaging sidecar (IMAGING_ML_URL, no token) + Groq (patient
            chat, free) + Transformers.js (built in, for RAG embeddings).
          </div>
        </div>
      </div>

      <div className="ds-ml__providers">
        {PROVIDERS.map((p) => {
          const isActive = !!p.llmId && p.llmId === active;
          return (
            <Accordion
              key={p.id}
              iconNode={
                <span className={`ds-ml__prov-ico ds-ml__prov-ico--${p.id}`} aria-hidden>
                  <Icon name={p.icon} size={18} />
                </span>
              }
              title={p.name}
              subtitle={p.usedFor}
              aside={
                <span className="ds-ml__prov-aside">
                  {isActive ? (
                    <Badge tone="success" size="sm" icon="circle-check">
                      Active for chat
                    </Badge>
                  ) : null}
                  {statusFor(p) === "optional" ? (
                    <Badge tone="outline" size="sm">
                      Optional
                    </Badge>
                  ) : (
                    <StatusBadge status={statusFor(p)} size="sm" />
                  )}
                </span>
              }
            >
              <div className="ds-ml__prov-body">
                <div className="ds-ml__env">
                  <span className="ds-ml__env-k">Env key</span>
                  {p.envKey ? (
                    <>
                      <code className="ds-ml__env-v">
                        {p.envKey}=<span className="ds-ml__mask">{p.maskedExample}{MASK}</span>
                      </code>
                      <CopyButton text={`${p.envKey}=`} label="Copy key name" className="ds-ml-copy" />
                    </>
                  ) : (
                    <code className="ds-ml__env-v">No key needed</code>
                  )}
                </div>
                <div className="ds-ml__tier">
                  <Icon name="badge-check" size={14} /> {p.freeTier}
                </div>
                <div className="ds-eyebrow" style={{ marginTop: 14 }}>
                  Setup steps
                </div>
                <ol className="ds-ml__steps">
                  {p.steps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
                {p.envKey ? (
                  <Button variant="secondary" size="sm" href={p.freeUrl} external iconRight="external-link">
                    Get a free {p.name.replace(/\s*\(.*\)$/, "")} key
                  </Button>
                ) : (
                  <Button variant="ghost" size="sm" href={p.freeUrl} external iconRight="external-link">
                    Xenova models on HuggingFace
                  </Button>
                )}
              </div>
            </Accordion>
          );
        })}
      </div>

      <section className="ds-section">
        <div className="ds-eyebrow" style={{ marginBottom: 10 }}>
          Your .env file — example
        </div>
        <CodeBlock
          prompt={null}
          label=".env example"
          copyText={["HF_API_TOKEN=", "GEMINI_API_KEY=", "GROQ_API_KEY=", "RAG_EMBEDDING_PROVIDER=auto", "LLM_PROVIDER=groq"].join("\n")}
          lines={[
            "# Replace each masked value with your own key",
            `HF_API_TOKEN=hf_${MASK}`,
            `GEMINI_API_KEY=AIza${MASK}`,
            `GROQ_API_KEY=gsk_${MASK}`,
            "RAG_EMBEDDING_PROVIDER=auto",
            "LLM_PROVIDER=groq"
          ]}
        />
        <p className="ds-tiny" style={{ marginTop: 10 }}>
          Copy gives you the template with empty values — paste your real keys into the server’s .env, never into the browser.
        </p>
      </section>
    </div>
  );
}
