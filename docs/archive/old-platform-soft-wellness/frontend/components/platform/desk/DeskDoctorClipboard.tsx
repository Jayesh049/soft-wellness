"use client";

import type { ReactNode } from "react";

export function DeskDoctorClipboard({
  initials,
  name,
  specialty,
  credentials,
  experience,
  started,
  hospital,
  status,
  tipLeafSrc,
  onOpenTip,
  tipDisabled,
  footer,
}: {
  initials: string;
  name: string;
  specialty: string;
  credentials?: string;
  experience?: string;
  started?: string;
  hospital?: string;
  status: string;
  tipLeafSrc: string;
  onOpenTip: () => void;
  tipDisabled: boolean;
  footer?: ReactNode;
}) {
  return (
    <div className="consult-sidebar sw-desk-clipboard-wrap">
      <div className="sw-desk-clipboard">
        <div className="sw-desk-clip" aria-hidden />
        <div className="sw-desk-clip-sheet">
          <div className="sw-desk-clip-title">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/clinic-desk/leaf-mark.svg" alt="" width={16} height={16} />
            Doctor Details
          </div>
          <div className="sw-desk-clip-profile">
            <div className="sw-desk-clip-av">{initials}</div>
            <div className="sw-desk-clip-who">
              <div className="sw-desk-clip-name">{name}</div>
              <div className="sw-desk-clip-cred">{credentials || specialty}</div>
              {experience ? <div className="sw-desk-clip-hospital">{experience}</div> : null}
            </div>
          </div>
          <div className="sw-desk-clip-rule">
            <span>Specialty</span>
            <strong>{specialty}</strong>
          </div>
          <div className="sw-desk-clip-rule">
            <span>Started</span>
            <strong>{started || "—"}</strong>
          </div>
          <div className="sw-desk-clip-rule">
            <span>Hospital / Clinic</span>
            <strong>{hospital || "—"}</strong>
          </div>
          <div className="sw-desk-clip-rule">
            <span>Status</span>
            <strong>{status}</strong>
          </div>
          <button
            className="sw-desk-tip-box"
            data-tour="consult-tip"
            onClick={onOpenTip}
            disabled={tipDisabled}
            type="button"
          >
            <span className="sw-desk-tip-head">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={tipLeafSrc} alt="" className="sw-desk-tip-leaf sw-desk-prop-photo" />
              <strong className="sw-desk-tip-heading">Tip</strong>
            </span>
            <span className="sw-desk-tip-body">
              Small daily choices create lasting wellness.
            </span>
          </button>
        </div>
      </div>
      {footer}
    </div>
  );
}
