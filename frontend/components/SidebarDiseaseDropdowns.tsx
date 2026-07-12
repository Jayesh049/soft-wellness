"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { trainingPill } from "../lib/disease-training-pill";
import type { DiseaseSummary } from "../lib/types";

function SidebarDropdown({
  id,
  label,
  icon,
  count,
  open,
  onToggle,
  children
}: {
  id: string;
  label: string;
  icon: string;
  count?: number;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <>
      <button type="button" className={`ddt${open ? " op" : ""}`} onClick={onToggle} aria-expanded={open} aria-controls={id}>
        <i className={`ti ${icon} ni-ic`} aria-hidden />
        <span className="ni-label">
          {label}
          {count !== undefined ? ` (${count})` : ""}
        </span>
        <i className="ti ti-chevron-right dda" aria-hidden />
      </button>
      <div className={`ddb${open ? " op" : ""}`} id={id}>
        {children}
      </div>
    </>
  );
}

export function SidebarDiseaseDropdowns({ diseases }: { diseases: DiseaseSummary[] }) {
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  const imaging = diseases.filter((d) => d.category === "imaging");
  const clinical = diseases.filter((d) => d.category === "clinical");
  const signal = diseases.filter((d) => d.category === "signal");

  const [open, setOpen] = useState({ img: false, clin: false, sig: false, ml: false });

  // Open the disease's own section (detector): X-ray/report demo, samples + accuracy.
  function pickDisease(slug: string) {
    router.push(`/diseases/${slug}`);
  }

  function diseaseActive(slug: string) {
    return pathname === `/diseases/${slug}`;
  }

  function renderDiseaseItem(d: DiseaseSummary) {
    const pill = trainingPill(d);
    const accPct = d.accuracy != null ? Math.round(d.accuracy * 100) : null;
    return (
      <button
        key={d.slug}
        type="button"
        className={`ni sb-dd-item${diseaseActive(d.slug) ? " on" : ""}`}
        onClick={() => pickDisease(d.slug)}
      >
        <span className="sb-dd-name">{d.name}</span>
        <span
          className={`tp ${pill.className}`}
          title={accPct != null ? `${pill.label} · ${accPct}% test accuracy${d.cvAuc != null ? ` · CV-AUC ${d.cvAuc.toFixed(2)}` : ""}` : pill.label}
        >
          {accPct != null ? `${accPct}%` : pill.label}
        </span>
      </button>
    );
  }

  return (
    <>
      <div className="nav-sec-lbl" style={{ marginTop: 6 }}>
        Disease Categories
      </div>

      <SidebarDropdown
        id="dd-img"
        icon="ti-microscope"
        label="Imaging"
        count={imaging.length}
        open={open.img}
        onToggle={() => setOpen((s) => ({ ...s, img: !s.img }))}
      >
        {imaging.map(renderDiseaseItem)}
      </SidebarDropdown>

      <SidebarDropdown
        id="dd-clin"
        icon="ti-stethoscope"
        label="Clinical"
        count={clinical.length}
        open={open.clin}
        onToggle={() => setOpen((s) => ({ ...s, clin: !s.clin }))}
      >
        {clinical.map(renderDiseaseItem)}
      </SidebarDropdown>

      <SidebarDropdown
        id="dd-sig"
        icon="ti-wave-sine"
        label="Signal"
        count={signal.length}
        open={open.sig}
        onToggle={() => setOpen((s) => ({ ...s, sig: !s.sig }))}
      >
        {signal.map(renderDiseaseItem)}
      </SidebarDropdown>

      <SidebarDropdown
        id="dd-ml"
        icon="ti-robot"
        label="ML Sidecar"
        open={open.ml}
        onToggle={() => setOpen((s) => ({ ...s, ml: !s.ml }))}
      >
        <Link href="/ml/training-status" className={`ni${pathname === "/ml/training-status" ? " on" : ""}`}>
          <i className="ti ti-chart-line ni-ic" aria-hidden />
          <span className="ni-label">Training status</span>
        </Link>
        <Link href="/ml/api-tokens" className={`ni${pathname === "/ml/api-tokens" ? " on" : ""}`}>
          <i className="ti ti-key ni-ic" aria-hidden />
          <span className="ni-label">Free API tokens</span>
        </Link>
        <Link href="/ml/setup" className={`ni${pathname === "/ml/setup" ? " on" : ""}`}>
          <i className="ti ti-settings ni-ic" aria-hidden />
          <span className="ni-label">Setup guide</span>
        </Link>
      </SidebarDropdown>
    </>
  );
}
