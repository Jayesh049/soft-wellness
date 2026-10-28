"use client";

/**
 * Health records (patients): lab reports, scans, prescriptions and other files, plus the way
 * into the Medical Hub, in three layouts chosen by the theme:
 *   Nordic Morning — a header, a row of category counts in large light numerals, then folders,
 *                    files and a white "ticket" preview in hairline columns.
 *   Deep Harbor    — a list pane (the folder tree) beside a detail pane (the files in that
 *                    folder, the selected file and the Medical Hub).
 *   Sage Journal   — a page header, four category cards and one white card with the browser.
 * Same data and actions as the Soft Wellness version: GET /health-records each time the section
 * opens, the same folder tree and category rules, View / Download for the selected file (the stored
 * file, or the record's details as JSON when nothing is stored) and the Medical Hub link.
 */
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { platformApi } from "../platform-api";
import { usePtTheme } from "../pt/theme";
import { PtIcon, type PtIconName } from "../pt/PtIcon";
import { PtBar } from "../pt/PtShell";
import { PtView, Tag } from "./common";

export type HealthRecordsViewProps = {
  active: boolean;
  onOpenHub: () => void;
};

type RecordFile = {
  id: string;
  name: string;
  category: string;
  date: string;
  type: string;
  size: string;
  storagePath?: string | null;
};

type FolderNode = {
  id: string;
  label: string;
  children?: FolderNode[];
  files?: RecordFile[];
};

function inCategory(file: RecordFile, needles: string[]): boolean {
  const hay = `${file.category} ${file.name}`.toLowerCase();
  return needles.some((n) => hay.includes(n));
}

const KNOWN = ["blood", "lab", "cbc", "lipid", "urine", "x-ray", "xray", "scan", "imaging", "discharge", "certificate", "prescription", "rx"];

function buildTree(files: RecordFile[]): FolderNode[] {
  return [
    {
      id: "all",
      label: "All records",
      children: [
        {
          id: "labs",
          label: "Labs",
          children: [
            { id: "blood", label: "Blood tests", files: files.filter((f) => inCategory(f, ["blood", "lab", "cbc", "lipid"])) },
            { id: "urine", label: "Urine tests", files: files.filter((f) => inCategory(f, ["urine"])) },
          ],
        },
        {
          id: "imaging",
          label: "Imaging",
          children: [{ id: "xrays", label: "X-rays", files: files.filter((f) => inCategory(f, ["x-ray", "xray", "scan", "imaging"])) }],
        },
        {
          id: "docs",
          label: "Documents",
          children: [
            { id: "discharge", label: "Discharge summaries", files: files.filter((f) => inCategory(f, ["discharge"])) },
            { id: "certs", label: "Medical certificates", files: files.filter((f) => inCategory(f, ["certificate"])) },
          ],
        },
        { id: "rx", label: "Prescriptions", files: files.filter((f) => inCategory(f, ["prescription", "rx"])) },
        { id: "other", label: "Other", files: files.filter((f) => !inCategory(f, KNOWN)) },
      ],
    },
  ];
}

function findFolder(nodes: FolderNode[], id: string): FolderNode | null {
  for (const n of nodes) {
    if (n.id === id) return n;
    if (n.children) {
      const hit = findFolder(n.children, id);
      if (hit) return hit;
    }
  }
  return null;
}

function collectFiles(node: FolderNode | null): RecordFile[] {
  if (!node) return [];
  const out = [...(node.files || [])];
  for (const c of node.children || []) out.push(...collectFiles(c));
  return out;
}

type FolderRow = { node: FolderNode; depth: number; count: number };

function flatten(nodes: FolderNode[], depth = 0, out: FolderRow[] = []): FolderRow[] {
  for (const n of nodes) {
    out.push({ node: n, depth, count: collectFiles(n).length });
    if (n.children) flatten(n.children, depth + 1, out);
  }
  return out;
}

type CategoryId = "labs" | "imaging" | "rx";
const CATEGORIES: { id: CategoryId; label: string; sub: string; icon: PtIconName; tone: "sage" | "sky" | "blush" }[] = [
  { id: "labs", label: "Labs", sub: "View lab reports", icon: "flask", tone: "sage" },
  { id: "imaging", label: "Imaging", sub: "View scans & images", icon: "file", tone: "sky" },
  { id: "rx", label: "Prescriptions", sub: "View prescriptions", icon: "pill", tone: "blush" },
];

const FOLDER_ICON: Record<string, PtIconName> = {
  all: "inbox",
  labs: "flask",
  imaging: "eye",
  docs: "clipboard",
  rx: "pill",
  other: "file",
};

/** View opens the stored file in a new tab; without one, the record's details as JSON (as before). */
function openRecord(file: RecordFile, download: boolean) {
  if (file.storagePath) {
    const a = document.createElement("a");
    a.href = file.storagePath;
    a.target = download ? "_self" : "_blank";
    a.rel = "noopener noreferrer";
    if (download) a.download = file.name;
    a.click();
    return;
  }
  const blob = new Blob(
    [JSON.stringify({ id: file.id, name: file.name, category: file.category, date: file.date, type: file.type }, null, 2)],
    { type: "application/json" }
  );
  const url = URL.createObjectURL(blob);
  if (download) {
    const a = document.createElement("a");
    a.href = url;
    a.download = `${file.name.replace(/\s+/g, "-").toLowerCase()}.json`;
    a.click();
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function useRecords(active: boolean, onOpenHub: () => void) {
  const uid = "rec" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const [records, setRecords] = useState<RecordFile[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [folderId, setFolderId] = useState("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setError(null);
      const data = await platformApi<{ records?: RecordFile[] }>("/health-records");
      setRecords(data.records || []);
    } catch (e) {
      setError((e as Error).message || "Could not load records");
    } finally {
      setLoading(false);
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetches the records each time the section is shown; load() marks the request as loading
    if (active) void load();
  }, [active, load]);

  const tree = useMemo(() => buildTree(records), [records]);
  const rows = useMemo(() => flatten(tree), [tree]);
  const folder = useMemo(() => findFolder(tree, folderId), [tree, folderId]);
  const files = useMemo(() => collectFiles(folder), [folder]);
  const selected = files.find((f) => f.id === selectedId) || files[0] || null;

  const pickFolder = (id: string) => {
    setFolderId(id);
    setSelectedId(collectFiles(findFolder(tree, id))[0]?.id ?? null);
  };
  const count = (id: string) => collectFiles(findFolder(tree, id)).length;

  return {
    uid,
    records,
    error,
    loading,
    hydrated,
    rows,
    folder,
    folderId,
    folderLabel: folder?.label || "All records",
    files,
    selected,
    pickFolder,
    pickFile: (id: string) => setSelectedId(id),
    count,
    openRecord,
    openHub: onOpenHub,
    reload: load,
  };
}

type R = ReturnType<typeof useRecords>;

export function HealthRecordsView({ active, onOpenHub }: HealthRecordsViewProps) {
  const { theme } = usePtTheme();
  const r = useRecords(active, onOpenHub);
  return (
    <PtView active={active} label="Health records" className={`pt-records pt-records--${theme}`}>
      {theme === "harbor" ? <HarborRecords r={r} /> : theme === "sage" ? <SageRecords r={r} /> : <NordicRecords r={r} />}
    </PtView>
  );
}

/* ═══════════════════════ shared pieces ═══════════════════════ */

function RecError({ r }: { r: R }) {
  if (!r.error) return null;
  return (
    <p className="pt-error rec-error" role="alert">
      <span>{r.error}</span>
      <button type="button" className="pt-link" onClick={() => void r.reload()}>
        Try again
      </button>
    </p>
  );
}

function FolderList({ r }: { r: R }) {
  return (
    <ul className="rec-folders">
      {r.rows.map(({ node, depth, count }) => (
        <li key={node.id}>
          <button
            type="button"
            className="rec-folder"
            data-depth={depth}
            aria-current={r.folderId === node.id ? "true" : undefined}
            onClick={() => r.pickFolder(node.id)}
          >
            <span className="rec-folder__label">{node.label}</span>
            <span className="rec-folder__count">
              {r.hydrated ? count : ""}
              <span className="pt-sr"> {count === 1 ? "file" : "files"}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function FileList({ r }: { r: R }) {
  if (!r.hydrated && r.loading) return <p className="pt-muted rec-empty">Loading your records…</p>;
  if (!r.files.length) return <p className="pt-muted rec-empty">No files in this folder yet.</p>;
  return (
    <ul className="rec-files">
      {r.files.map((f) => (
        <li key={f.id}>
          <button type="button" className="rec-file" aria-current={r.selected?.id === f.id ? "true" : undefined} onClick={() => r.pickFile(f.id)}>
            <PtIcon name="file" size={18} />
            <span className="rec-file__text">
              <strong>{f.name}</strong>
              <span>
                {f.date} · {f.type}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function RecordPreview({ r, level = 3 }: { r: R; level?: 2 | 3 }) {
  const f = r.selected;
  if (!r.hydrated && r.loading) return <p className="pt-muted">Loading your records…</p>;
  if (!f) return <p className="pt-muted">Select a file to preview.</p>;
  const H = level === 2 ? "h2" : "h3";
  return (
    <div className="rec-preview">
      <span className="rec-doc" aria-hidden>
        <PtIcon name="file" size={34} strokeWidth={1.4} />
      </span>
      <H className="rec-preview__name">{f.name}</H>
      <dl className="rec-meta">
        <div>
          <dt>Category</dt>
          <dd>{f.category}</dd>
        </div>
        <div>
          <dt>Date</dt>
          <dd>{f.date}</dd>
        </div>
        <div>
          <dt>Type</dt>
          <dd>{f.type}</dd>
        </div>
        <div>
          <dt>Size</dt>
          <dd>{f.size}</dd>
        </div>
      </dl>
      <div className="rec-actions">
        <button type="button" className="pt-btn pt-btn--ghost" onClick={() => r.openRecord(f, false)}>
          <PtIcon name="external" size={16} />
          {f.storagePath ? "View" : "View details"}
          <span className="pt-sr"> (opens in a new tab)</span>
        </button>
        <button type="button" className="pt-btn pt-btn--primary" onClick={() => r.openRecord(f, true)}>
          <PtIcon name="download" size={16} />
          {f.storagePath ? "Download" : "Download details"}
        </button>
      </div>
      {!f.storagePath ? (
        <p className="pt-note">No file is stored with this record, so View and Download give its details (name, category, date and type) as JSON.</p>
      ) : null}
    </div>
  );
}

function HubBlock({ r, className }: { r: R; className: string }) {
  return (
    <div className={className}>
      <div>
        <strong className="rec-hub__title">
          <PtIcon name="sparkle" size={16} />
          Medical Hub
        </strong>
        <p>Upload a lab report or a scan for an educational AI explanation.</p>
      </div>
      <button type="button" className="pt-btn pt-btn--ghost" onClick={r.openHub}>
        Open Medical Hub
        <PtIcon name="arrowRight" size={16} strokeWidth={2} />
      </button>
    </div>
  );
}

/* ═══════════════════════ Nordic Morning ═══════════════════════ */

function NordicRecords({ r }: { r: R }) {
  return (
    <div className="ptn-wrap nrec">
      <header className="nrec-head">
        <div>
          <p className="pt-kicker">Your files</p>
          <h1 className="nrec-title">Health records</h1>
          <p className="nrec-sub">Lab reports, scans and prescriptions in one place, with the Medical Hub a step away.</p>
        </div>
        <button type="button" className="pt-btn pt-btn--ghost nrec-hubbtn" onClick={r.openHub}>
          <PtIcon name="sparkle" size={16} />
          Open Medical Hub
        </button>
      </header>
      <RecError r={r} />
      <ul className="nrec-cats" aria-label="Categories">
        {CATEGORIES.map((c) => (
          <li key={c.id}>
            <button type="button" className="nrec-cat" aria-pressed={r.folderId === c.id} onClick={() => r.pickFolder(c.id)}>
              <strong className="pt-num">{r.hydrated ? r.count(c.id) : "—"}</strong>
              <span>{c.label}</span>
              <em>{c.sub}</em>
            </button>
          </li>
        ))}
        <li>
          <button type="button" className="nrec-cat" onClick={r.openHub}>
            <strong aria-hidden>
              <PtIcon name="arrowRight" size={46} strokeWidth={1.1} />
            </strong>
            <span>Medical Hub</span>
            <em>All records &amp; tools</em>
          </button>
        </li>
      </ul>
      <div className="nrec-cols">
        <section className="nrec-col" aria-labelledby={`${r.uid}-folders`}>
          <h2 className="pt-kicker" id={`${r.uid}-folders`}>
            Folders
          </h2>
          <FolderList r={r} />
        </section>
        <section className="nrec-col" aria-labelledby={`${r.uid}-files`}>
          <h2 className="pt-kicker" id={`${r.uid}-files`}>
            {r.folderLabel} <b>{r.hydrated ? r.files.length : ""}</b>
          </h2>
          <FileList r={r} />
        </section>
        <section className="nrec-col nrec-col--ticket" aria-label="Selected file">
          <div className="nrec-ticket">
            <RecordPreview r={r} level={2} />
          </div>
        </section>
      </div>
    </div>
  );
}

/* ═══════════════════════ Deep Harbor ═══════════════════════ */

function HarborRecords({ r }: { r: R }) {
  return (
    <div className="pth-split hrec">
      <div className="pth-list">
        <div className="pth-list__head">
          <p className="hrec-kicker">Your files</p>
          <h1 className="pt-h1" id={`${r.uid}-title`}>
            Health records
          </h1>
          <p className="hrec-sub">Lab reports, scans and prescriptions in one place.</p>
        </div>
        <div className="pth-group">
          <h2>Folders</h2>
          <ul className="pth-rows">
            {r.rows.map(({ node, depth, count }) => (
              <li key={node.id}>
                <button
                  type="button"
                  className="pth-row hrec-row"
                  data-depth={depth}
                  aria-current={r.folderId === node.id ? "true" : undefined}
                  onClick={() => r.pickFolder(node.id)}
                >
                  {depth < 2 ? (
                    <span className={`pth-ico${node.id === "all" ? " pth-ico--info" : ""}`} aria-hidden>
                      <PtIcon name={FOLDER_ICON[node.id] || "file"} size={16} />
                    </span>
                  ) : null}
                  <span className="pth-row__body">
                    <span className="pth-row__top">
                      <strong>{node.label}</strong>
                      <b>
                        {r.hydrated ? count : ""}
                        <span className="pt-sr"> {count === 1 ? "file" : "files"}</span>
                      </b>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="pth-detail">
        <PtBar crumbs={["Health records", r.folderLabel]} />
        <div className="pth-body">
          <RecError r={r} />
          <div className="hrec-grid">
            <section className="pt-card hrec-card" aria-labelledby={`${r.uid}-files`}>
              <div className="pt-card__head">
                <h2 className="pt-card__title" id={`${r.uid}-files`}>
                  {r.folderLabel}
                </h2>
                {r.hydrated ? (
                  <Tag tone="line">
                    {r.files.length} {r.files.length === 1 ? "file" : "files"}
                  </Tag>
                ) : null}
              </div>
              <FileList r={r} />
            </section>
            <section className="pt-card hrec-card" aria-label="Selected file">
              <RecordPreview r={r} level={2} />
            </section>
          </div>
          <section className="pt-card" aria-label="Medical Hub">
            <HubBlock r={r} className="rec-hub" />
          </section>
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════ Sage Journal ═══════════════════════ */

function SageRecords({ r }: { r: R }) {
  return (
    <div className="srec">
      <header className="srec-head">
        <span className="srec-head__ico" aria-hidden>
          <PtIcon name="file" size={22} strokeWidth={1.7} />
        </span>
        <div>
          <h1 className="srec-title">Health records</h1>
          <p className="srec-sub">Lab reports and Medical Hub tools — kept soft and in one place.</p>
        </div>
      </header>
      <RecError r={r} />
      <ul className="srec-cats" aria-label="Categories">
        {CATEGORIES.map((c) => (
          <li key={c.id}>
            <button type="button" className="srec-cat" aria-pressed={r.folderId === c.id} onClick={() => r.pickFolder(c.id)}>
              <span className={`srec-ico srec-ico--${c.tone}`} aria-hidden>
                <PtIcon name={c.icon} size={20} />
              </span>
              <span className="srec-cat__text">
                <strong>{c.label}</strong>
                <span>{c.sub}</span>
              </span>
              <b className="srec-count">
                {r.hydrated ? r.count(c.id) : ""}
                <span className="pt-sr"> {r.count(c.id) === 1 ? "file" : "files"}</span>
              </b>
            </button>
          </li>
        ))}
        <li>
          <button type="button" className="srec-cat" onClick={r.openHub}>
            <span className="srec-ico srec-ico--butter" aria-hidden>
              <PtIcon name="sparkle" size={20} />
            </span>
            <span className="srec-cat__text">
              <strong>Medical Hub</strong>
              <span>All records &amp; tools</span>
            </span>
            <PtIcon name="arrowRight" size={18} className="srec-cat__go" />
          </button>
        </li>
      </ul>

      <section className="pt-card srec-browser" aria-labelledby={`${r.uid}-files`}>
        <div className="srec-grid">
          <div className="srec-pane">
            <h2 className="srec-label">Folders</h2>
            <FolderList r={r} />
          </div>
          <div className="srec-pane">
            <h2 className="srec-label" id={`${r.uid}-files`}>
              {r.folderLabel}
            </h2>
            <FileList r={r} />
          </div>
          <div className="srec-pane srec-pane--preview">
            <RecordPreview r={r} />
          </div>
        </div>
      </section>
      <HubBlock r={r} className="pt-card rec-hub srec-hub" />
    </div>
  );
}
