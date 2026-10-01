"use client";

import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { Icon, type IconName } from "./icons";
import { formatBytes } from "./format";

function matchesAccept(file: File, accept: string): boolean {
  if (!accept) return true;
  const parts = accept.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const name = file.name.toLowerCase();
  const type = (file.type || "").toLowerCase();
  return parts.some((p) => {
    if (p.startsWith(".")) return name.endsWith(p);
    if (p.endsWith("/*")) return type.startsWith(p.slice(0, -1));
    return type === p;
  });
}

/**
 * Drag & drop + click + keyboard file picker.
 * Rejects files that don't match `accept` with a clear message instead of failing later.
 */
export function UploadZone({
  accept,
  onFile,
  title,
  hint,
  icon = "upload",
  disabled,
  compact,
  maxBytes,
  children,
  id
}: {
  accept: string;
  onFile: (file: File) => void;
  title: ReactNode;
  hint?: ReactNode;
  icon?: IconName;
  disabled?: boolean;
  compact?: boolean;
  maxBytes?: number;
  children?: ReactNode;
  id?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const depth = useRef(0);

  function take(file: File | undefined | null) {
    if (!file) return;
    if (!matchesAccept(file, accept)) {
      setError(`“${file.name}” isn’t a supported file type. Accepted: ${accept.replace(/application\//g, "").replace(/image\//g, "")}.`);
      return;
    }
    if (maxBytes && file.size > maxBytes) {
      setError(`“${file.name}” is ${formatBytes(file.size)} — the limit is ${formatBytes(maxBytes)}.`);
      return;
    }
    setError(null);
    onFile(file);
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    depth.current = 0;
    setDrag(false);
    if (disabled) return;
    take(e.dataTransfer.files?.[0]);
  }

  return (
    <div>
      <div
        id={id}
        className={`ds-upload${compact ? " ds-upload--compact" : ""}`}
        data-drag={drag ? "true" : undefined}
        data-disabled={disabled ? "true" : undefined}
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled || undefined}
        aria-describedby={error ? `${id ?? "upload"}-err` : undefined}
        onClick={() => !disabled && inputRef.current?.click()}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragEnter={(e) => {
          e.preventDefault();
          if (disabled) return;
          depth.current += 1;
          setDrag(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) e.dataTransfer.dropEffect = "copy";
        }}
        onDragLeave={() => {
          depth.current = Math.max(0, depth.current - 1);
          if (depth.current === 0) setDrag(false);
        }}
        onDrop={onDrop}
      >
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          hidden
          tabIndex={-1}
          onChange={(e) => {
            take(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <span className="ds-upload__icon" aria-hidden>
          <Icon name={drag ? "file-up" : icon} size={24} />
        </span>
        <span className="ds-upload__title">{drag ? "Drop to upload" : title}</span>
        {hint ? <span className="ds-upload__hint">{hint}</span> : null}
        {children}
      </div>
      {error ? (
        <p id={`${id ?? "upload"}-err`} className="ds-field__error" role="alert" style={{ marginTop: 10 }}>
          <Icon name="circle-alert" size={14} /> {error}
        </p>
      ) : null}
    </div>
  );
}

export function FileCard({
  name,
  size,
  kind = "file",
  thumbUrl,
  status,
  onRemove,
  removeLabel = "Remove file"
}: {
  name: string;
  size?: number;
  kind?: "pdf" | "image" | "file";
  thumbUrl?: string | null;
  status?: ReactNode;
  onRemove?: () => void;
  removeLabel?: string;
}) {
  return (
    <div className="ds-file">
      <span className="ds-file__thumb" aria-hidden>
        {thumbUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumbUrl} alt="" />
        ) : (
          <Icon name={kind === "pdf" ? "file-text" : kind === "image" ? "image" : "file"} size={20} />
        )}
      </span>
      <div style={{ minWidth: 0, flex: "1 1 auto" }}>
        <div className="ds-file__name" title={name}>
          {name}
        </div>
        <div className="ds-file__meta">
          {size != null ? <span>{formatBytes(size)}</span> : null}
          {status}
        </div>
      </div>
      {onRemove ? (
        <button type="button" className="ds-icon-btn" onClick={onRemove} aria-label={removeLabel}>
          <Icon name="x" size={16} />
        </button>
      ) : null}
    </div>
  );
}
