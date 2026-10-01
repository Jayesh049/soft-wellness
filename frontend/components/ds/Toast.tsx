"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon } from "./icons";
import { Portal } from "./Overlay";

type ToastTone = "success" | "error" | "info";
type ToastItem = { id: number; tone: ToastTone; title: string; description?: string; leaving?: boolean };

type ToastApi = { toast: (t: { tone?: ToastTone; title: string; description?: string; durationMs?: number }) => void };

const ToastCtx = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);

  const dismiss = useCallback((id: number) => {
    setItems((list) => list.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    window.setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), 200);
  }, []);

  const toast = useCallback<ToastApi["toast"]>(
    ({ tone = "info", title, description, durationMs = 4200 }) => {
      const id = ++seq.current;
      setItems((list) => [...list.slice(-3), { id, tone, title, description }]);
      window.setTimeout(() => dismiss(id), durationMs);
    },
    [dismiss]
  );

  const api = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastCtx.Provider value={api}>
      {children}
      <Portal>
        <div className="ds-toast-region" role="region" aria-label="Notifications" aria-live="polite">
          {items.map((t) => (
            <div key={t.id} className={`ds-toast ds-toast--${t.tone}`} data-leaving={t.leaving ? "true" : undefined} role={t.tone === "error" ? "alert" : "status"}>
              <span className="ds-toast__icon" aria-hidden>
                <Icon name={t.tone === "success" ? "circle-check" : t.tone === "error" ? "circle-x" : "info"} size={18} />
              </span>
              <div style={{ flex: "1 1 auto", minWidth: 0 }}>
                <div className="ds-toast__title">{t.title}</div>
                {t.description ? <div className="ds-toast__desc">{t.description}</div> : null}
              </div>
              <button type="button" className="ds-icon-btn" style={{ width: 28, height: 28 }} onClick={() => dismiss(t.id)} aria-label="Dismiss notification">
                <Icon name="x" size={15} />
              </button>
            </div>
          ))}
        </div>
      </Portal>
    </ToastCtx.Provider>
  );
}

/** Falls back to a no-op outside the shell so components stay portable. */
export function useToast(): ToastApi {
  return useContext(ToastCtx) ?? { toast: () => {} };
}
