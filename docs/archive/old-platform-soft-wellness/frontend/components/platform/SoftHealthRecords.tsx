"use client";

/**
 * Soft Wellness — Health Records (category grid + folder browser).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  IconDocument,
  IconFlask,
  IconHub,
  IconPill,
  SoftIconBadge,
} from "./SoftNavIcons";
import { platformApi } from "./platform-api";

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

function buildTree(files: RecordFile[]): FolderNode[] {
  return [
    {
      id: "all",
      label: "All Records",
      children: [
        {
          id: "labs",
          label: "Labs",
          children: [
            { id: "blood", label: "Blood Tests", files: files.filter((f) => inCategory(f, ["blood", "lab", "cbc", "lipid"])) },
            { id: "urine", label: "Urine Tests", files: files.filter((f) => inCategory(f, ["urine"])) },
          ],
        },
        {
          id: "imaging",
          label: "Imaging",
          children: [{ id: "xrays", label: "X-Rays", files: files.filter((f) => inCategory(f, ["x-ray", "xray", "scan", "imaging"])) }],
        },
        {
          id: "docs",
          label: "Documents",
          children: [
            { id: "discharge", label: "Discharge Summaries", files: files.filter((f) => inCategory(f, ["discharge"])) },
            { id: "certs", label: "Medical Certificates", files: files.filter((f) => inCategory(f, ["certificate"])) },
          ],
        },
        {
          id: "rx",
          label: "Prescriptions",
          files: files.filter((f) => inCategory(f, ["prescription", "rx"])),
        },
        {
          id: "other",
          label: "Other",
          files: files.filter(
            (f) =>
              !inCategory(f, [
                "blood",
                "lab",
                "cbc",
                "lipid",
                "urine",
                "x-ray",
                "xray",
                "scan",
                "imaging",
                "discharge",
                "certificate",
                "prescription",
                "rx",
              ])
          ),
        },
      ],
    },
  ];
}

type View = "grid" | "browse";
type Category = "labs" | "imaging" | "rx" | "hub";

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

export function SoftHealthRecords({
  active,
  onOpenHub,
}: {
  active: boolean;
  onOpenHub: () => void;
}) {
  const [view, setView] = useState<View>("grid");
  const [folderId, setFolderId] = useState("all");
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [records, setRecords] = useState<RecordFile[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const data = await platformApi<{ records?: RecordFile[] }>("/health-records");
      setRecords(data.records || []);
    } catch (e) {
      setError((e as Error).message || "Could not load records");
    }
  }, []);

  useEffect(() => {
    if (active) void load();
  }, [active, load]);

  const tree = useMemo(() => buildTree(records), [records]);
  const folder = useMemo(() => findFolder(tree, folderId), [tree, folderId]);
  const files = useMemo(() => collectFiles(folder), [folder]);
  const selectedFile = files.find((f) => f.id === selectedFileId) || files[0] || null;

  const openRecord = (file: RecordFile, download: boolean) => {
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
  };

  const openCategory = (cat: Category) => {
    if (cat === "hub") {
      onOpenHub();
      return;
    }
    const map: Record<Category, string> = {
      labs: "labs",
      imaging: "imaging",
      rx: "rx",
      hub: "all",
    };
    setFolderId(map[cat]);
    setView("browse");
    const f = findFolder(tree, map[cat]);
    const first = collectFiles(f)[0];
    setSelectedFileId(first?.id ?? null);
  };

  const renderTree = (nodes: FolderNode[], depth = 0) =>
    nodes.map((n) => (
      <div key={n.id} className="sw-rec-tree-group" style={{ paddingLeft: depth * 12 }}>
        <button
          type="button"
          className={`sw-rec-tree-item${folderId === n.id ? " on" : ""}`}
          onClick={() => {
            setFolderId(n.id);
            const first = collectFiles(n)[0];
            setSelectedFileId(first?.id ?? null);
          }}
        >
          {n.label}
        </button>
        {n.children ? renderTree(n.children, depth + 1) : null}
      </div>
    ));

  return (
    <div className={`panel${active ? " active" : ""}`}>
      <div className="sw-records">
        <header className="sw-records-head">
          {view === "browse" ? (
            <button type="button" className="sw-records-back" onClick={() => setView("grid")}>
              ← Back to categories
            </button>
          ) : (
            <p className="sw-records-kicker">Your files</p>
          )}
          <h1>Health Records</h1>
          <p>Lab reports and Medical Hub tools — kept soft and in one place.</p>
          {error ? <p className="sw-err">{error}</p> : null}
        </header>

        {view === "grid" ? (
          <div className="sw-records-cat-grid">
            <button type="button" className="sw-records-cat-card" onClick={() => openCategory("labs")}>
              <SoftIconBadge tone="sage" size={48}>
                <IconFlask size={22} />
              </SoftIconBadge>
              <h2>Labs</h2>
              <p>View lab reports</p>
            </button>
            <button type="button" className="sw-records-cat-card" onClick={() => openCategory("imaging")}>
              <SoftIconBadge tone="blue" size={48}>
                <IconDocument size={22} />
              </SoftIconBadge>
              <h2>Imaging</h2>
              <p>View scans &amp; images</p>
            </button>
            <button type="button" className="sw-records-cat-card" onClick={() => openCategory("rx")}>
              <SoftIconBadge tone="peach" size={48}>
                <IconPill size={22} />
              </SoftIconBadge>
              <h2>Rx</h2>
              <p>View prescriptions</p>
            </button>
            <button type="button" className="sw-records-cat-card hub" onClick={() => openCategory("hub")}>
              <SoftIconBadge tone="mint" size={48}>
                <IconHub size={22} />
              </SoftIconBadge>
              <h2>Hub</h2>
              <p>All records &amp; tools</p>
            </button>
          </div>
        ) : (
          <div className="sw-records-browser">
            <aside className="sw-records-tree">{renderTree(tree)}</aside>
            <div className="sw-records-files">
              {files.length === 0 ? (
                <p className="sw-muted">No files in this folder yet.</p>
              ) : (
                files.map((f) => (
                  <button
                    type="button"
                    key={f.id}
                    className={`sw-records-file-row${selectedFile?.id === f.id ? " on" : ""}`}
                    onClick={() => setSelectedFileId(f.id)}
                  >
                    <IconDocument size={16} />
                    <span>{f.name}</span>
                    <em>{f.date}</em>
                  </button>
                ))
              )}
            </div>
            <section className="sw-records-preview">
              {!selectedFile ? (
                <p className="sw-muted">Select a file to preview.</p>
              ) : (
                <>
                  <div className="sw-records-preview-doc" aria-hidden>
                    <IconDocument size={48} />
                  </div>
                  <h3>{selectedFile.name}</h3>
                  <dl className="sw-records-meta">
                    <div>
                      <dt>Category</dt>
                      <dd>{selectedFile.category}</dd>
                    </div>
                    <div>
                      <dt>Date</dt>
                      <dd>{selectedFile.date}</dd>
                    </div>
                    <div>
                      <dt>Type</dt>
                      <dd>{selectedFile.type}</dd>
                    </div>
                    <div>
                      <dt>Size</dt>
                      <dd>{selectedFile.size}</dd>
                    </div>
                  </dl>
                  <div className="sw-records-preview-actions">
                    <button type="button" className="sw-records-cta ghost" onClick={() => openRecord(selectedFile, false)}>
                      View
                    </button>
                    <button type="button" className="sw-records-dl" onClick={() => openRecord(selectedFile, true)}>
                      Download
                    </button>
                  </div>
                </>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
