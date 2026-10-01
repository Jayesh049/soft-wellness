"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";

/** Copy text to the clipboard with a fallback for non-secure contexts. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function CopyButton({ text, label = "Copy", className }: { text: string; label?: string; className?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      className={className ?? "ds-code__copy"}
      data-copied={state === "copied" ? "true" : undefined}
      onClick={async () => {
        const ok = await copyText(text);
        setState(ok ? "copied" : "failed");
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setState("idle"), 1800);
      }}
      aria-label={state === "copied" ? "Copied to clipboard" : `${label}: ${text.slice(0, 60)}`}
    >
      <Icon name={state === "copied" ? "check" : state === "failed" ? "circle-x" : "copy"} size={13} strokeWidth={2} />
      {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : label}
    </button>
  );
}

export function CodeBlock({
  lines,
  prompt = "$",
  copy = true,
  copyText: copyOverride,
  label
}: {
  lines: string[];
  prompt?: string | null;
  copy?: boolean;
  /** What the copy button puts on the clipboard (defaults to the non-comment lines). */
  copyText?: string;
  label?: string;
}) {
  const text = lines.join("\n");
  return (
    <div className="ds-code" role="group" aria-label={label ?? "Command"}>
      {/* Focusable so keyboard users can scroll long lines. */}
      <pre tabIndex={0}>
        {lines.map((l, i) => (
          <div key={i}>
            {l.startsWith("#") ? (
              <span className="ds-code__comment">{l}</span>
            ) : (
              <>
                {prompt ? <span className="ds-code__prompt">{prompt}</span> : null}
                {l}
              </>
            )}
          </div>
        ))}
      </pre>
      {copy ? <CopyButton text={copyOverride ?? (lines.filter((l) => !l.startsWith("#")).join("\n") || text)} /> : null}
    </div>
  );
}
