"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DiseaseSummary } from "../../lib/types";
import {
  deleteAnswerHistoryItem,
  extractQaFromRow,
  fetchAnswerHistory,
  type AnswerHistoryRow
} from "../../lib/answer-history";
import { clearHistory, historyModelFact, loadHistory, removeHistoryItem, type HistoryItem } from "../../lib/history";
import { evaluationOf } from "../../lib/evaluation";
import { formatScore, imagingHistoryMeta } from "../../lib/score";
import { isSignedInHint } from "../../lib/platform-client";
import { loadReportOrganSession, type ReportOrganSession } from "../../lib/report-organ-session";
import { diseaseIcon, diseaseTitle } from "../../lib/ds/disease-visuals";
import { PageHeader } from "../ds/PageHeader";
import { Badge } from "../ds/Badge";
import { Button } from "../ds/Button";
import { Segmented } from "../ds/Segmented";
import { ConfirmDialog, Drawer } from "../ds/Overlay";
import { EmptyState, ErrorState, Skeleton, describeError } from "../ds/States";
import { ProgressRing } from "../ds/Metric";
import { Icon, type IconName } from "../ds/icons";
import { useToast } from "../ds/Toast";
import { clockTime, dayLabel, humanize, timeAgo } from "../ds/format";
import { FormattedText } from "../chat/FormattedText";
import { orderedSources, providerName } from "../chat/sources";
import { RISK } from "../disease/ResultView";

type Kind = "chat" | "imaging" | "clinical" | "report";
type Filter = "all" | Kind;

type Entry =
  | { kind: "chat"; id: string; at: number; title: string; body: string; row: AnswerHistoryRow }
  | { kind: "imaging" | "clinical"; id: string; at: number; title: string; body: string; det: HistoryItem }
  | { kind: "report"; id: string; at: number; title: string; body: string; rep: ReportOrganSession };

const KIND: Record<Kind, { label: string; icon: IconName; tone: string }> = {
  chat: { label: "Chat", icon: "message-circle", tone: "ai" },
  imaging: { label: "Imaging", icon: "scan-line", tone: "forest" },
  clinical: { label: "Clinical", icon: "stethoscope", tone: "forest" },
  report: { label: "Report", icon: "file-search", tone: "warning" }
};

const PAGE = 25;

function snippet(text: string, n = 180): string {
  const flat = text.replace(/[*#`>_]/g, "").replace(/\s+/g, " ").trim();
  return flat.length > n ? `${flat.slice(0, n).trim()}…` : flat;
}

export function HistoryTimeline({ diseases }: { diseases: DiseaseSummary[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const { toast } = useToast();
  const bySlug = useMemo(() => new Map(diseases.map((d) => [d.slug, d])), [diseases]);

  const [rows, setRows] = useState<AnswerHistoryRow[] | null>(null);
  const [rowsError, setRowsError] = useState<{ message: string; detail?: string } | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [loadingMore, setLoadingMore] = useState(false);
  const [dets, setDets] = useState<HistoryItem[]>([]);
  const [rep, setRep] = useState<ReportOrganSession | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  /** null until the browser has been asked; saved answers need a session. */
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<null | { type: "one"; entry: Entry } | { type: "local-all" }>(null);
  const [busy, setBusy] = useState(false);
  const deepLinked = useRef(false);

  const loadRows = useCallback(async (n: number) => {
    try {
      const r = await fetchAnswerHistory(n);
      setRows(r);
      setRowsError(null);
    } catch (e) {
      setRows([]);
      setRowsError(describeError(e));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the sign-in hint, saved history and saved report from browser storage after mount, then fetches the answers
    setSignedIn(isSignedInHint());
    setDets(loadHistory());
    setRep(loadReportOrganSession());
    void loadRows(PAGE);
  }, [loadRows]);

  async function showMore() {
    const next = limit + PAGE;
    setLoadingMore(true);
    await loadRows(next);
    setLimit(next);
    setLoadingMore(false);
  }

  const entries = useMemo<Entry[]>(() => {
    const out: Entry[] = [];
    for (const r of rows ?? []) {
      const { question, answer } = extractQaFromRow(r);
      out.push({ kind: "chat", id: `qa-${r.id}`, at: new Date(r.createdAt).getTime(), title: question, body: answer, row: r });
    }
    for (const h of dets) {
      const cat = bySlug.get(h.slug)?.category;
      const kind = cat === "imaging" ? "imaging" : "clinical";
      out.push({
        kind,
        id: `det-${h.at}-${h.slug}`,
        at: new Date(h.at).getTime(),
        title: `${bySlug.get(h.slug) ? diseaseTitle(bySlug.get(h.slug)!) : h.name} — ${humanize(h.classification)}`,
        // An imaging score is not a calibrated probability: score and band, never a percentage.
        body: kind === "imaging" ? imagingHistoryMeta(h.score, h.riskLevel) : `${Math.round(h.confidence * 100)}% model confidence · ${h.riskLevel} risk`,
        det: h
      });
    }
    if (rep) {
      out.push({
        kind: "report",
        id: `rep-${rep.analyzedAt}`,
        at: rep.analyzedAt,
        title: rep.filename ? `Lab report analyzed — ${rep.filename}` : "Lab report analyzed",
        body: `${rep.organReport.organsWithData} organ systems · ${rep.organReport.totalMeasured} values measured`,
        rep
      });
    }
    return out.filter((e) => Number.isFinite(e.at)).sort((a, b) => b.at - a.at);
  }, [rows, dets, rep, bySlug]);

  const counts = useMemo(() => {
    const c: Record<Kind, number> = { chat: 0, imaging: 0, clinical: 0, report: 0 };
    for (const e of entries) c[e.kind] += 1;
    return c;
  }, [entries]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((e) => (filter === "all" || e.kind === filter) && (!q || `${e.title} ${e.body}`.toLowerCase().includes(q)));
  }, [entries, filter, query]);

  const groups = useMemo(() => {
    const g: Array<{ label: string; items: Entry[] }> = [];
    for (const e of visible) {
      const label = dayLabel(e.at);
      const last = g[g.length - 1];
      if (last && last.label === label) last.items.push(e);
      else g.push({ label, items: [e] });
    }
    return g;
  }, [visible]);

  // Deep link from recent activity: /history?open=qa-<id>
  useEffect(() => {
    if (deepLinked.current || rows === null) return;
    const id = params?.get("open");
    if (!id) return;
    deepLinked.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- opens the ?open= entry once, after the list has loaded; the reader can close it afterwards
    if (entries.some((e) => e.id === id)) setOpenId(id);
  }, [params, rows, entries]);

  const open = entries.find((e) => e.id === openId) ?? null;

  function closeDrawer() {
    setOpenId(null);
    if (params?.get("open")) router.replace("/history", { scroll: false });
  }

  async function confirmDelete() {
    if (!confirm) return;
    setBusy(true);
    try {
      if (confirm.type === "one") {
        const e = confirm.entry;
        if (e.kind === "chat") {
          await deleteAnswerHistoryItem(e.row.id);
          setRows((prev) => (prev ?? []).filter((r) => r.id !== e.row.id));
        } else if (e.kind === "imaging" || e.kind === "clinical") {
          removeHistoryItem(e.det.at, e.det.slug);
          setDets(loadHistory());
        }
        if (openId === e.id) setOpenId(null);
        toast({ tone: "success", title: "Entry deleted" });
      } else {
        clearHistory();
        setDets([]);
        toast({ tone: "success", title: "Detections cleared", description: "Removed from this device." });
      }
      setConfirm(null);
    } catch {
      toast({ tone: "error", title: "Couldn’t delete", description: "Is the backend running? Nothing was removed." });
    } finally {
      setBusy(false);
    }
  }

  const loading = rows === null;
  const canShowMore = !rowsError && (rows?.length ?? 0) >= limit;

  return (
    <div className="ds-hist">
      <PageHeader
        eyebrow="History"
        title="Your health timeline"
        description="Answers from Patient Chat (saved to your account when you are signed in), detections you ran on this device and your latest lab report — in one timeline."
        aside={
          <>
            <Badge tone="outline" icon="database" size="lg">
              Postgres · /api/answers
            </Badge>
            <Badge tone="outline" icon="monitor" size="lg">
              Detections · this device
            </Badge>
          </>
        }
      />

      {signedIn === false ? (
        <p className="ds-hist__signin" role="note">
          <Icon name="lock" size={14} /> Chat answers are saved to your account.{" "}
          <Link className="ds-link" href="/login?next=%2Fhistory">
            Sign in
          </Link>{" "}
          to see them here. Detections on this device are shown either way.
        </p>
      ) : null}

      <div className="ds-hist__toolbar" role="search">
        <Segmented<Filter>
          label="Filter by type"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All", count: entries.length },
            { value: "chat", label: "Chat", count: counts.chat, icon: "message-circle" },
            { value: "imaging", label: "Imaging", count: counts.imaging, icon: "scan-line" },
            { value: "clinical", label: "Clinical", count: counts.clinical, icon: "stethoscope" },
            { value: "report", label: "Report", count: counts.report, icon: "file-search" }
          ]}
        />
        <div className="ds-hist__tools">
          <div className="ds-input-wrap ds-hist__search">
            <Icon name="search" size={16} />
            <input
              className="ds-input"
              type="search"
              placeholder="Search questions, answers, diseases…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search history"
            />
          </div>
        </div>
      </div>

      {rowsError ? (
        <div className="ds-callout ds-callout--warning ds-hist__warn">
          <Icon name="database" size={17} />
          <div>
            <strong>Saved answers couldn’t load.</strong> {rowsError.message} Detections on this device are still shown.{" "}
            <button type="button" className="ds-link ds-hist__retry" onClick={() => void loadRows(limit)}>
              Try again
            </button>
          </div>
        </div>
      ) : null}

      {loading ? (
        <div className="ds-hist__skeleton" aria-label="Loading history">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="ds-hist__sk-row">
              <Skeleton w={36} h={36} r={12} />
              <div style={{ flex: 1 }}>
                <Skeleton h={13} w="58%" />
                <Skeleton h={11} w="86%" style={{ marginTop: 9 }} />
              </div>
            </div>
          ))}
        </div>
      ) : entries.length === 0 ? (
        rowsError ? (
          <ErrorState
            title="History is unavailable"
            description="The API didn’t respond and nothing has been saved on this device yet."
            detail="GET /api/answers"
            action={
              <Button variant="primary" iconLeft="refresh-cw" onClick={() => void loadRows(limit)}>
                Try again
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon="history"
            title="No history yet"
            description="Ask the care assistant a question or run a detector — your answers and results will appear here, grouped by day."
            action={
              <>
                <Button variant="primary" href="/chat" iconLeft="message-circle">
                  Ask the assistant
                </Button>
                <Button variant="secondary" href="/hub" iconLeft="layout-grid">
                  Run a detector
                </Button>
              </>
            }
          />
        )
      ) : visible.length === 0 ? (
        <EmptyState
          icon="search"
          title="Nothing matches"
          description="Try another word, or switch the filter back to All."
          compact
          action={
            <Button
              variant="secondary"
              iconLeft="x"
              onClick={() => {
                setQuery("");
                setFilter("all");
              }}
            >
              Reset filters
            </Button>
          }
        />
      ) : (
        <div className="ds-hist__timeline">
          {groups.map((g) => (
            <section key={g.label} className="ds-hist__day" aria-labelledby={`day-${g.label}`}>
              <h2 id={`day-${g.label}`} className="ds-hist__day-h">
                {g.label} <span className="ds-hist__day-n">{g.items.length}</span>
              </h2>
              <ol className="ds-hist__list ds-stagger">
                {g.items.map((e, i) => {
                  const meta = KIND[e.kind];
                  const icon = e.kind === "imaging" || e.kind === "clinical" ? diseaseIcon(e.det.slug, bySlug.get(e.det.slug)?.category) : meta.icon;
                  return (
                    <li key={e.id} className={`ds-hist__item ds-hist__item--${e.kind}`} style={{ ["--ds-i" as string]: Math.min(i, 10) }}>
                      <span className="ds-hist__node" aria-hidden>
                        <Icon name={icon} size={16} />
                      </span>
                      <button type="button" className="ds-hist__card" onClick={() => setOpenId(e.id)} aria-haspopup="dialog">
                        <span className="ds-hist__top">
                          <span className="ds-hist__kind">{meta.label}</span>
                          <span className="ds-hist__time ds-num">{clockTime(e.at)}</span>
                        </span>
                        <span className="ds-hist__title">{e.title}</span>
                        <span className="ds-hist__body">{e.kind === "chat" ? snippet(e.body) || "No answer text saved." : e.body}</span>
                        {e.kind === "chat" && Array.isArray(e.row.payload?.sourcesUsed) ? (
                          <span className="ds-hist__chips">
                            {orderedSources(e.row.payload!.sourcesUsed as string[]).map((s) => (
                              <span key={s.id} className={`ds-src ds-src--${s.kind}`}>
                                <Icon name={s.icon} size={11} /> {s.label}
                              </span>
                            ))}
                          </span>
                        ) : null}
                        {(e.kind === "imaging" || e.kind === "clinical") && RISK[e.det.riskLevel] ? (
                          <span className="ds-hist__chips">
                            <Badge tone={RISK[e.det.riskLevel].tone} size="sm" icon={RISK[e.det.riskLevel].icon}>
                              {RISK[e.det.riskLevel].label}
                            </Badge>
                          </span>
                        ) : null}
                      </button>
                      {e.kind !== "report" ? (
                        <button
                          type="button"
                          className="ds-icon-btn ds-hist__del"
                          onClick={() => setConfirm({ type: "one", entry: e })}
                          aria-label={`Delete “${e.title.slice(0, 60)}”`}
                          data-ds-tip="Delete"
                        >
                          <Icon name="trash-2" size={16} />
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}

          {canShowMore ? (
            <div className="ds-hist__more">
              <Button variant="secondary" onClick={() => void showMore()} loading={loadingMore} iconLeft="chevron-down">
                Show older answers
              </Button>
            </div>
          ) : null}
        </div>
      )}

      {!loading && dets.length > 0 ? (
        <div className="ds-hist__danger">
          <div>
            <div className="ds-hist__danger-t">Manage history</div>
            <p>Clearing removes the detections stored in this browser. It can’t be undone. Saved answers are deleted one at a time from their entry.</p>
          </div>
          <div className="ds-row ds-row--wrap" style={{ gap: 8 }}>
            <Button variant="ghost" size="sm" iconLeft="trash-2" onClick={() => setConfirm({ type: "local-all" })}>
              Clear detections on this device
            </Button>
          </div>
        </div>
      ) : null}

      <Drawer
        open={open != null}
        onClose={closeDrawer}
        title={open ? (open.kind === "chat" ? "Saved answer" : open.kind === "report" ? "Lab report" : "Detection result") : ""}
        subtitle={open ? `${dayLabel(open.at)} · ${clockTime(open.at)} · ${timeAgo(open.at)}` : undefined}
        icon={
          open ? (
            <span className={`ds-hist__drawer-ico ds-hist__drawer-ico--${open.kind}`} aria-hidden>
              <Icon name={KIND[open.kind].icon} size={18} />
            </span>
          ) : undefined
        }
        width={560}
        footer={
          open ? (
            <>
              {open.kind !== "report" ? (
                <Button variant="ghost" iconLeft="trash-2" onClick={() => setConfirm({ type: "one", entry: open })}>
                  Delete
                </Button>
              ) : null}
              <span style={{ flex: 1 }} />
              {open.kind === "chat" ? (
                <Button variant="primary" href="/chat" iconLeft="message-circle">
                  Ask a follow-up
                </Button>
              ) : open.kind === "report" ? (
                <Button variant="primary" href="/report/results/overview" iconRight="arrow-right">
                  Open results
                </Button>
              ) : (
                <Button variant="primary" href={`/diseases/${open.det.slug}`} iconLeft="refresh-cw">
                  Run again
                </Button>
              )}
            </>
          ) : undefined
        }
      >
        {open ? <EntryDetail entry={open} bySlug={bySlug} /> : null}
      </Drawer>

      <ConfirmDialog
        open={confirm != null}
        busy={busy}
        title={confirm?.type === "local-all" ? "Clear detections on this device?" : "Delete this entry?"}
        description={
          confirm?.type === "local-all"
            ? `Removes ${dets.length} detection${dets.length === 1 ? "" : "s"} stored in this browser. The models and your saved answers are not affected.`
            : confirm?.type === "one" && confirm.entry.kind === "chat"
              ? "This permanently deletes the question and answer from the database."
              : "This removes the detection from this browser."
        }
        confirmLabel={confirm?.type === "local-all" ? "Clear detections" : "Delete"}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}

function EntryDetail({ entry, bySlug }: { entry: Entry; bySlug: Map<string, DiseaseSummary> }) {
  if (entry.kind === "chat") {
    const p = entry.row.payload ?? {};
    const sources = Array.isArray(p.sourcesUsed) ? (p.sourcesUsed as string[]) : [];
    const provider = typeof p.llmProvider === "string" ? p.llmProvider : null;
    return (
      <div className="ds-hist__detail">
        <div className="ds-eyebrow">Question</div>
        <h3 className="ds-hist__q">{entry.title}</h3>
        <div className="ds-eyebrow" style={{ marginTop: 18 }}>
          Answer
        </div>
        <div className="ds-hist__a">{entry.body ? <FormattedText text={entry.body} /> : <p className="ds-tiny">No answer text was saved.</p>}</div>
        {sources.length ? (
          <div className="ds-hist__chips" style={{ marginTop: 14 }}>
            {orderedSources(sources).map((s) => (
              <span key={s.id} className={`ds-src ds-src--${s.kind}`} title={s.description}>
                <Icon name={s.icon} size={12} /> {s.label}
              </span>
            ))}
          </div>
        ) : null}
        <dl className="ds-hist__facts">
          <div>
            <dt>Source</dt>
            <dd>{humanize(entry.row.source || "rag")}</dd>
          </div>
          {provider ? (
            <div>
              <dt>Language model</dt>
              <dd>{providerName(provider)}</dd>
            </div>
          ) : null}
          <div>
            <dt>Saved</dt>
            <dd>{new Date(entry.row.createdAt).toLocaleString()}</dd>
          </div>
          <div>
            <dt>Record ID</dt>
            <dd className="ds-mono">{entry.row.id}</dd>
          </div>
        </dl>
        <p className="ds-tiny" style={{ marginTop: 14 }}>
          Educational answer — not a diagnosis. Discuss decisions about your care with a clinician.
        </p>
      </div>
    );
  }
  if (entry.kind === "report") {
    const organs = entry.rep.organReport.organs.filter((o) => o.hasData);
    return (
      <div className="ds-hist__detail">
        <h3 className="ds-hist__q">{entry.rep.filename ?? "Lab report"}</h3>
        <dl className="ds-hist__facts">
          <div>
            <dt>Organ systems</dt>
            <dd className="ds-num">{entry.rep.organReport.organsWithData}</dd>
          </div>
          <div>
            <dt>Values measured</dt>
            <dd className="ds-num">{entry.rep.organReport.totalMeasured}</dd>
          </div>
          <div>
            <dt>Stored</dt>
            <dd>Full results: this browser tab. Marker values: your Health Journal</dd>
          </div>
        </dl>
        {organs.length ? (
          <ul className="ds-hist__organs">
            {organs.map((o) => (
              <li key={o.organSlug}>
                <span>{o.organName}</span>
                <Badge size="sm" tone={o.overallStatus === "normal" ? "success" : o.overallStatus === "not-found" ? "neutral" : "warning"}>
                  {o.overallStatus === "not-found" ? "No data" : humanize(o.overallStatus)}
                </Badge>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    );
  }
  const d = entry.det;
  const disease = bySlug.get(d.slug);
  const risk = RISK[d.riskLevel];
  const modelFact = historyModelFact(d, disease);
  const imagingItem = entry.kind === "imaging";
  return (
    <div className="ds-hist__detail">
      <div className="ds-hist__det-top">
        <div style={{ minWidth: 0 }}>
          <div className="ds-eyebrow">{disease ? diseaseTitle(disease) : d.name}</div>
          <h3 className="ds-hist__q ds-hist__q--serif">{humanize(d.classification)}</h3>
          {risk ? (
            <Badge tone={risk.tone} icon={risk.icon} size="lg">
              {risk.label}
            </Badge>
          ) : null}
        </div>
        {imagingItem ? (
          // An imaging score is not a calibrated probability: the score (when it was saved) and the band, never a percentage.
          <ProgressRing
            value={typeof d.score === "number" ? d.score : 0}
            size={92}
            stroke={8}
            color={risk?.ring}
            label={typeof d.score === "number" ? `Model score ${formatScore(d.score)} of 1, not a calibrated probability` : "No model score was saved with this result"}
          >
            {typeof d.score === "number" ? formatScore(d.score) : "n/a"}
          </ProgressRing>
        ) : (
          <ProgressRing value={d.confidence} size={92} stroke={8} color={risk?.ring} label={`Model confidence ${(d.confidence * 100).toFixed(1)} percent`}>
            {(d.confidence * 100).toFixed(0)}%
          </ProgressRing>
        )}
      </div>
      <p className="ds-tiny" style={{ marginTop: 12 }}>
        {imagingItem
          ? "The model score is the image model's raw output from 0 to 1. It is not a calibrated probability and not the chance the condition is present."
          : "Confidence is the probability the model gave its own prediction, not the chance the condition is present."}
      </p>
      <dl className="ds-hist__facts">
        <div>
          <dt>Model</dt>
          <dd>{disease ? `${diseaseTitle(disease)} detector` : d.slug}</dd>
        </div>
        {modelFact.kind === "accuracy" ? (
          <div>
            <dt>Held-out accuracy</dt>
            <dd className="ds-num" title={`${modelFact.n} held-out images, 95% CI ${(modelFact.ci95[0] * 100).toFixed(1)}–${(modelFact.ci95[1] * 100).toFixed(1)}%`}>
              {(modelFact.accuracy * 100).toFixed(1)}% <span className="ds-faint">n={modelFact.n}</span>
            </dd>
          </div>
        ) : modelFact.kind === "changed" ? (
          <div>
            <dt>Held-out accuracy</dt>
            <dd title="The model was retrained or replaced after this result, so today's held-out number does not describe it.">Model since changed</dd>
          </div>
        ) : modelFact.kind === "not-recorded" ? (
          <div>
            <dt>Held-out accuracy</dt>
            <dd title="This result was saved before the app recorded which model file answered, so no held-out number is shown for it.">Model version not recorded</dd>
          </div>
        ) : modelFact.kind === "not-served" ? (
          <div>
            <dt>Model today</dt>
            <dd title={disease ? evaluationOf(disease).detail : undefined}>{modelFact.label}</dd>
          </div>
        ) : null}
        <div>
          <dt>Stored</dt>
          <dd>This device only</dd>
        </div>
      </dl>
      <Link href={`/diseases/${d.slug}`} className="ds-link" style={{ display: "inline-block", marginTop: 14 }}>
        Open the {disease ? diseaseTitle(disease) : d.name} detector
      </Link>
    </div>
  );
}
