"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { DiseaseSummary } from "../../lib/types";
import { CATEGORY_META, diseaseIcon, diseaseTitle } from "../../lib/ds/disease-visuals";
import { evaluationOf } from "../../lib/evaluation";
import { Icon, type IconName } from "../ds/icons";
import { Portal, usePresence } from "../ds/Overlay";
import { useModalA11y } from "../../lib/use-modal-a11y";
import { useScrollLock } from "../ds/hooks";
import { CARE_NAV, MAIN_NAV, ML_NAV } from "./nav";
import { MARKETPLACE_ENABLED } from "../../lib/features";

type Option = {
  id: string;
  group: "Pages" | "Disease models" | "Actions";
  title: string;
  subtitle?: string;
  icon: IconName;
  haystack: string;
  run: () => void;
};

export function CommandPalette({
  open,
  onClose,
  diseases,
  onToggleTheme,
  isDark
}: {
  open: boolean;
  onClose: () => void;
  diseases: DiseaseSummary[];
  onToggleTheme: () => void;
  isDark: boolean;
}) {
  const router = useRouter();
  const { mounted, closing } = usePresence(open, 140);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  useModalA11y(open, onClose, boxRef);
  useScrollLock(open);

  useEffect(() => {
    if (open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- each opening starts from an empty query; open is the parent's prop, so no handler here sees it change
      setQ("");
      setSel(0);
      window.setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const options = useMemo<Option[]>(() => {
    const go = (href: string) => () => {
      onClose();
      router.push(href);
    };
    const pages: Option[] = [...MAIN_NAV, ...ML_NAV, ...CARE_NAV].map((n) => ({
      id: `p-${n.href}`,
      group: "Pages",
      title: n.label,
      subtitle: n.external ? (MARKETPLACE_ENABLED ? "Signed-in doctor & patient platform" : "Your signed-in profile and reminders") : n.href,
      icon: n.icon,
      haystack: `${n.label} ${n.keywords ?? ""} ${n.href}`.toLowerCase(),
      run: go(n.href)
    }));
    const models: Option[] = diseases.map((d) => ({
      id: `d-${d.slug}`,
      group: "Disease models",
      title: diseaseTitle(d),
      subtitle: `${CATEGORY_META[d.category].label} · ${d.accuracy != null ? `${Math.round(d.accuracy * 100)}% held-out` : evaluationOf(d).headline}`,
      icon: diseaseIcon(d.slug, d.category),
      haystack: `${d.name} ${d.slug} ${d.category} ${d.description}`.toLowerCase(),
      run: go(`/diseases/${d.slug}`)
    }));
    const actions: Option[] = [
      {
        id: "a-theme",
        group: "Actions",
        title: isDark ? "Switch to light mode" : "Switch to dark mode",
        icon: isDark ? "sun" : "moon",
        haystack: "theme dark light mode appearance",
        run: () => {
          onToggleTheme();
          onClose();
        }
      },
      {
        id: "a-chat",
        group: "Actions",
        title: "Ask the care assistant",
        subtitle: "Patient Chat",
        icon: "message-circle-heart",
        haystack: "ask question chat assistant",
        run: go("/chat")
      },
      {
        id: "a-report",
        group: "Actions",
        title: "Analyze a lab report",
        subtitle: "Upload a de-identified PDF",
        icon: "file-up",
        haystack: "upload pdf analyze report lab",
        run: go("/report")
      }
    ];
    return [...pages, ...models, ...actions];
  }, [diseases, isDark, onClose, onToggleTheme, router]);

  const filtered = useMemo(() => {
    const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return options.filter((o) => o.group !== "Disease models" || ["brain-tumor", "pneumonia", "diabetes", "heart-disease"].some((s) => o.id === `d-${s}`));
    return options.filter((o) => terms.every((t) => o.haystack.includes(t) || o.title.toLowerCase().includes(t))).slice(0, 24);
  }, [options, q]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  if (!mounted) return null;

  const groups = ["Pages", "Disease models", "Actions"] as const;
  let idx = -1;

  return (
    <Portal>
      <div className="ds-backdrop" data-closing={closing ? "true" : undefined} onClick={onClose} aria-hidden />
      <div className="ds-palette-wrap">
        <div ref={boxRef} className="ds-palette" role="dialog" aria-modal="true" aria-label="Search Agents Assemble">
          <div className="ds-palette__input-row">
            <Icon name="search" size={19} />
            <input
              ref={inputRef}
              className="ds-palette__input"
              placeholder="Search diseases, models and pages…"
              value={q}
              onChange={(e) => {
                // A new query starts the highlight at its first result.
                setQ(e.target.value);
                setSel(0);
              }}
              role="combobox"
              aria-expanded="true"
              aria-controls="ds-palette-list"
              aria-activedescendant={filtered[sel] ? `ds-opt-${filtered[sel]!.id}` : undefined}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setSel((s) => Math.min(filtered.length - 1, s + 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setSel((s) => Math.max(0, s - 1));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  filtered[sel]?.run();
                }
              }}
            />
            <span className="ds-kbd">Esc</span>
          </div>
          <div ref={listRef} className="ds-palette__list" id="ds-palette-list" role="listbox" aria-label="Results">
            {filtered.length === 0 ? (
              <div className="ds-state ds-state--compact">
                <div className="ds-state__desc">No matches for “{q}”. Try a disease, an organ or a page name.</div>
              </div>
            ) : (
              groups.map((g) => {
                const opts = filtered.filter((o) => o.group === g);
                if (!opts.length) return null;
                return (
                  <div key={g} role="group" aria-label={g}>
                    <div className="ds-palette__group">{g}</div>
                    {opts.map((o) => {
                      idx += 1;
                      const i = idx;
                      return (
                        <button
                          key={o.id}
                          id={`ds-opt-${o.id}`}
                          type="button"
                          role="option"
                          aria-selected={sel === i}
                          data-idx={i}
                          className="ds-palette__opt"
                          onMouseMove={() => setSel(i)}
                          onClick={() => o.run()}
                        >
                          <span className="ds-palette__opt-ico" aria-hidden>
                            <Icon name={o.icon} size={16} />
                          </span>
                          <span style={{ minWidth: 0 }}>
                            <span className="ds-palette__opt-title" style={{ display: "block" }}>
                              {o.title}
                            </span>
                            {o.subtitle ? (
                              <span className="ds-palette__opt-sub" style={{ display: "block" }}>
                                {o.subtitle}
                              </span>
                            ) : null}
                          </span>
                          {sel === i ? <Icon name="corner-down-left" size={15} className="ds-faint" style={{ marginLeft: "auto" }} /> : null}
                        </button>
                      );
                    })}
                  </div>
                );
              })
            )}
          </div>
          <div className="ds-palette__foot" aria-hidden>
            <span>
              <span className="ds-kbd">↑</span>
              <span className="ds-kbd">↓</span> navigate
            </span>
            <span>
              <span className="ds-kbd">↵</span> open
            </span>
            <span>
              <span className="ds-kbd">Esc</span> close
            </span>
          </div>
        </div>
      </div>
    </Portal>
  );
}
