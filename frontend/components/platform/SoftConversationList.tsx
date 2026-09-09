"use client";

import { useMemo } from "react";
import type { ApptRow } from "./SoftAppointments";

function relTime(iso?: string | null, slot?: number): string {
  if (!iso) {
    if (slot === 2) return "Yesterday";
    if (slot === 3) return "2 Days Ago";
    return "Tap to start";
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Today";
  const diff = Date.now() - d.getTime();
  const day = 86_400_000;
  const t = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (diff < day) return `${t} · Today`;
  if (diff < 2 * day) return "Yesterday";
  if (diff < 3 * day) return "2 Days Ago";
  return d.toLocaleDateString([], { day: "numeric", month: "short" });
}

/**
 * Physical 3-compartment cardboard taskboard.
 * Structure: tray → wells (boxes) → stacked sheets → card text
 */
export function SoftConversationList({
  rows,
  userId: _userId,
  activeId,
  onSelect,
  onNew,
  leafOrder,
}: {
  rows: ApptRow[];
  userId: string;
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew?: () => void;
  leafOrder?: string[];
}) {
  const slots = useMemo(() => {
    const list = rows.slice(0, 3);
    while (list.length < 3) list.push(null as unknown as ApptRow);
    return list.map((row, i) => ({ row: row || null, slot: i + 1 }));
  }, [rows]);

  return (
    <aside className="sw-tb" aria-label="Conversation taskboard">
      {/* Outer cardboard tray */}
      <div className="sw-tb-tray">
        {slots.map(({ row, slot }, idx) => {
          const empty = !row;
          const on = !!row && row.id === activeId;
          const when = relTime(
            row ? row.updatedAt || row.scheduledAt || row.startedAt : null,
            empty ? slot : undefined
          );
          return (
            <div key={row?.id || `well-${slot}`} className="sw-tb-well-wrap">
              {/* Recessed compartment / box */}
              <div className={`sw-tb-well${on ? " on" : ""}${empty ? " empty" : ""}`}>
                <button
                  type="button"
                  className="sw-tb-hit"
                  onClick={() => (row ? onSelect(row.id) : onNew?.())}
                  title={`Conversation ${slot}`}
                >
                  {/* Stacked paper edges behind the top card */}
                  <span className="sw-tb-stack" aria-hidden>
                    <span className="sw-tb-sheet sh4" />
                    <span className="sw-tb-sheet sh3" />
                    <span className="sw-tb-sheet sh2" />
                    <span className="sw-tb-sheet sh1" />
                  </span>

                  {/* Top card — text goes here */}
                  <span className="sw-tb-card">
                    <span className="sw-tb-row">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={leafOrder?.[idx] || leafOrder?.[0] || "/clinic-desk/leaf-mark.svg"}
                        alt=""
                        className="sw-tb-leaf sw-desk-prop-photo"
                      />
                      <strong className="sw-tb-title">Conversation {slot}</strong>
                    </span>
                    <span className="sw-tb-meta">{when}</span>
                    <span className="sw-tb-rules" aria-hidden>
                      <i />
                      <i />
                      <i />
                    </span>
                  </span>
                </button>
              </div>
              {idx < slots.length - 1 && <div className="sw-tb-divider" aria-hidden />}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
