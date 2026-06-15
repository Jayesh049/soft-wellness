"use client";

import { useState } from "react";

type Provider = {
  id: string;
  name: string;
  icon: string;
  envKey: string;
  freeUrl: string;
  freeTier: string;
  steps: string[];
  color: string;
  usedFor: string;
  required: boolean;
};

const PROVIDERS: Provider[] = [
  {
    id: "xenova",
    name: "Xenova Transformers (Local)",
    icon: "🏠",
    envKey: "(no key needed)",
    freeUrl: "https://huggingface.co/Xenova",
    freeTier: "100% free — runs in Node.js process",
    steps: [
      "Already built-in — no sign-up required.",
      "Models auto-download on first use to local cache.",
      "Set EMBEDDING_PROVIDER=xenova in your .env (default).",
      "Models are cached in node_modules/.cache/xenova."
    ],
    color: "var(--risk-low)",
    usedFor: "Default embeddings for Ayurveda + Medical RAG",
    required: false
  },
  {
    id: "huggingface",
    name: "HuggingFace Inference API",
    icon: "🤗",
    envKey: "HF_API_TOKEN",
    freeUrl: "https://huggingface.co/settings/tokens",
    freeTier: "Free tier — ~1000 requests/day",
    steps: [
      "Go to huggingface.co → Sign up (free).",
      "Settings → Access Tokens → New token → Read.",
      "Copy the token (starts with hf_...).",
      "Add to .env: HF_API_TOKEN=hf_yourtoken",
      "Used for pneumonia (ViT) and TB chest-X-ray models."
    ],
    color: "#f97316",
    usedFor: "Pneumonia ViT model, TB chest X-ray model",
    required: true
  },
  {
    id: "gemini",
    name: "Google Gemini",
    icon: "✨",
    envKey: "GEMINI_API_KEY",
    freeUrl: "https://aistudio.google.com/app/apikey",
    freeTier: "Free tier — 15 req/min, 1M tokens/day",
    steps: [
      "Go to aistudio.google.com → Sign in with Google.",
      "Click 'Get API key' → Create API key in new project.",
      "Copy the key (starts with AIza...).",
      "Add to .env: GEMINI_API_KEY=AIzayourkey",
      "Used for Ayurveda RAG, Medical RAG synthesis, Chat."
    ],
    color: "#06b6d4",
    usedFor: "RAG synthesis, Patient chat, Yoga recommendations",
    required: false
  },
  {
    id: "groq",
    name: "Groq (Ultra-fast LLM)",
    icon: "⚡",
    envKey: "GROQ_API_KEY",
    freeUrl: "https://console.groq.com/keys",
    freeTier: "Free tier — very generous rate limits",
    steps: [
      "Go to console.groq.com → Sign up (free).",
      "API Keys → Create API Key.",
      "Copy the key (starts with gsk_...).",
      "Add to .env: GROQ_API_KEY=gsk_yourkey",
      "Groq is the default for Patient Chat (fastest)."
    ],
    color: "#8b5cf6",
    usedFor: "Patient chat (default), fast synthesis fallback",
    required: false
  },
  {
    id: "openai",
    name: "OpenAI (optional)",
    icon: "🧠",
    envKey: "OPENAI_API_KEY",
    freeUrl: "https://platform.openai.com/api-keys",
    freeTier: "Paid — skip if using Gemini + Groq",
    steps: [
      "Only needed if you want GPT-4o embeddings or chat.",
      "Gemini + Groq cover all features for free.",
      "If you want: platform.openai.com → API keys → Create.",
      "Add to .env: OPENAI_API_KEY=sk_yourkey",
      "Set EMBEDDING_PROVIDER=openai to use for RAG."
    ],
    color: "#6366f1",
    usedFor: "Alternative embeddings, GPT-4o chat (optional)",
    required: false
  }
];

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => { void navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1800); }}
      style={{ fontSize: 9, background: copied ? "rgba(34,197,94,.2)" : "color-mix(in srgb, var(--txt) 6%, transparent)", border: "1px solid color-mix(in srgb, var(--txt) 10%, transparent)", borderRadius: 4, color: copied ? "var(--risk-low)" : "var(--txt3,#888)", cursor: "pointer", padding: "2px 7px", transition: "all .2s" }}
    >
      {copied ? "✓ Copied" : "Copy"}
    </button>
  );
}

function ProviderCard({ p }: { p: Provider }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ border: `1px solid ${open ? p.color + "44" : "var(--bdr,var(--surface2))"}`, borderRadius: 12, overflow: "hidden", marginBottom: 12, transition: "border-color .2s" }}>
      {/* Header */}
      <button
        type="button"
        onClick={() => setOpen((x) => !x)}
        style={{ width: "100%", background: open ? `${p.color}08` : "color-mix(in srgb, var(--txt) 2%, transparent)", border: "none", cursor: "pointer", padding: "14px 16px", display: "flex", alignItems: "center", gap: 12, textAlign: "left" }}
      >
        <span style={{ fontSize: 22 }}>{p.icon}</span>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700, fontSize: 14, color: "var(--txt,#eee)" }}>{p.name}</div>
          <div style={{ fontSize: 11, color: "var(--txt3,#888)", marginTop: 2 }}>{p.usedFor}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
          <span style={{ fontSize: 10, fontWeight: 700, color: p.required ? "#f97316" : "var(--risk-low)", background: p.required ? "rgba(249,115,22,.1)" : "rgba(34,197,94,.1)", border: `1px solid ${p.required ? "rgba(249,115,22,.3)" : "rgba(34,197,94,.3)"}`, borderRadius: 4, padding: "2px 6px" }}>
            {p.required ? "Recommended" : p.id === "xenova" ? "Built-in" : "Optional"}
          </span>
          <span style={{ fontSize: 9, color: "var(--txt3,#666)", fontStyle: "italic" }}>{p.freeTier}</span>
        </div>
        <span style={{ color: "var(--txt3,#888)", fontSize: 12, marginLeft: 8 }}>{open ? "▲" : "▼"}</span>
      </button>

      {/* Expanded content */}
      {open && (
        <div style={{ padding: "0 16px 16px", background: "rgba(0,0,0,.15)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12, padding: "8px 12px", background: "rgba(0,0,0,.3)", borderRadius: 8, border: "1px solid color-mix(in srgb, var(--txt) 6%, transparent)" }}>
            <span style={{ fontSize: 10, color: "var(--txt3,#888)", fontWeight: 600 }}>ENV KEY</span>
            <code style={{ fontSize: 11, color: p.color, fontFamily: "monospace", flex: 1 }}>{p.envKey}</code>
            {p.envKey !== "(no key needed)" && <CopyButton text={`${p.envKey}=`} />}
          </div>

          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--txt3,#888)", marginBottom: 8 }}>
            Setup steps
          </div>
          <ol style={{ margin: 0, paddingLeft: 18 }}>
            {p.steps.map((step, i) => (
              <li key={i} style={{ fontSize: 12, color: "var(--txt2,#ccc)", lineHeight: 1.7, marginBottom: 4 }}>{step}</li>
            ))}
          </ol>

          {p.freeUrl && p.envKey !== "(no key needed)" && (
            <div style={{ marginTop: 12 }}>
              <a
                href={p.freeUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{ fontSize: 12, color: p.color, fontWeight: 600, textDecoration: "none", background: `${p.color}12`, border: `1px solid ${p.color}33`, borderRadius: 6, padding: "6px 14px", display: "inline-block" }}
              >
                🔗 Get free {p.name} key →
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function MlApiTokens() {
  return (
    <div style={{ maxWidth: 720 }}>
      <div style={{ marginBottom: 24 }}>
        <div style={{ fontSize: 22, fontWeight: 700, color: "var(--txt,#eee)", marginBottom: 6 }}>🔑 Free API Tokens</div>
        <div style={{ fontSize: 13, color: "var(--txt3,#888)", lineHeight: 1.6, marginBottom: 16 }}>
          Every feature works with free-tier APIs. No credit card required for HuggingFace, Gemini, or Groq.
          Add keys to your <code style={{ fontSize: 12, background: "color-mix(in srgb, var(--txt) 6%, transparent)", borderRadius: 4, padding: "1px 5px" }}>.env</code> file.
        </div>
        <div style={{ background: "rgba(34,197,94,.07)", border: "1px solid rgba(34,197,94,.2)", borderRadius: 10, padding: "12px 16px", fontSize: 12, color: "var(--txt2,#ccc)", lineHeight: 1.7 }}>
          <strong style={{ color: "var(--risk-low)" }}>Minimum setup for full functionality:</strong>
          <br />HuggingFace (imaging models) + Groq (patient chat, free) + Xenova (already built-in for RAG embeddings)
        </div>
      </div>

      {PROVIDERS.map((p) => <ProviderCard key={p.id} p={p} />)}

      <div style={{ marginTop: 24, padding: "14px 16px", background: "color-mix(in srgb, var(--txt) 2%, transparent)", border: "1px solid var(--bdr,var(--surface2))", borderRadius: 10, fontSize: 11, color: "var(--txt3,#888)", lineHeight: 1.7 }}>
        <strong style={{ color: "var(--txt2,#ccc)" }}>Your .env file example:</strong>
        <pre style={{ fontFamily: "monospace", fontSize: 10, color: "var(--risk-low)", background: "rgba(0,0,0,.3)", borderRadius: 6, padding: "10px 12px", marginTop: 8, overflowX: "auto" }}>
{`HF_API_TOKEN=hf_your_token_here
GEMINI_API_KEY=AIza_your_key_here
GROQ_API_KEY=gsk_your_key_here
EMBEDDING_PROVIDER=xenova
LLM_PROVIDER=groq`}
        </pre>
      </div>
    </div>
  );
}
