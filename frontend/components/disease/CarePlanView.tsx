"use client";

import { useState } from "react";
import type { CarePlan, Doctor } from "../../lib/types";
import { Icon, type IconName } from "../ds/icons";
import { Badge } from "../ds/Badge";
import { Modal } from "../ds/Overlay";
import { Button } from "../ds/Button";
import { SectionHeader } from "../ds/PageHeader";
import { initials } from "../ds/format";

const INTENSITY: Record<string, { tone: "success" | "warning" | "danger"; label: string }> = {
  low: { tone: "success", label: "Low intensity" },
  moderate: { tone: "warning", label: "Moderate" },
  high: { tone: "danger", label: "High intensity" }
};

const AFFIRMATION_ICON: Record<string, IconName> = {
  presence: "eye",
  agency: "zap",
  support: "heart-handshake",
  compassion: "heart",
  hope: "sunrise",
  rest: "moon",
  trust: "shield-check",
  celebration: "sparkles",
  consistency: "refresh-cw",
  agni: "sun"
};

/** Said when a plan lists no medicines and carries no note of its own. */
const DEFAULT_MEDICATION_NOTE =
  "No medicines are listed for this plan. Any medicine and its dose are decided by your treating doctor.";
const DEFAULT_CHILD_MEDICATION_NOTE =
  "A child's medicine dose depends on weight and is set by the paediatrician, so no doses are shown. Aspirin is not given to anyone under 16 unless a specialist prescribes it.";

/** Said when no listed doctor's specialty matches and the plan carries no note of its own. */
const DEFAULT_NO_SPECIALIST_NOTE = "No doctor in this app's list matches this condition yet. Ask your doctor for a referral.";

/** Synthetic care plan from /api/diseases/:slug/care-plan — same content, calmer presentation. */
export function CarePlanView({ plan }: { plan: CarePlan }) {
  const [doctor, setDoctor] = useState<Doctor | null>(null);
  // A child's plan never shows a medicines table, even if one arrived.
  const childPlan = plan.audience === "child";
  const showMedicines = Boolean(doctor && doctor.medications.length > 0 && !childPlan);
  const medicationNote =
    plan.medicationNote?.trim() || (childPlan ? DEFAULT_CHILD_MEDICATION_NOTE : DEFAULT_MEDICATION_NOTE);
  // A plan with no medicines table (a child's, or no reviewed list) says why in its body, not only inside a doctor's profile.
  const showMedicationNoteInBody = childPlan || Boolean(plan.medicationNote?.trim());
  // Doctors are listed only when their specialty matches; with none, the plan's own note says so in the Specialists section.
  const noSpecialists = plan.topDoctors.length === 0;
  const noSpecialistNote = noSpecialists
    ? (plan.disclaimers.find((d) => /^No doctor in this app's list/.test(d)) ?? DEFAULT_NO_SPECIALIST_NOTE)
    : undefined;
  const disclaimers = plan.disclaimers.filter((d) => d !== noSpecialistNote);

  return (
    <section className="ds-section ds-careplan" aria-labelledby="ds-careplan-h">
      <SectionHeader
        id="ds-careplan-h"
        eyebrow="Care plan"
        title={`Personal health overview · ${plan.diseaseName}`}
        serif
        description="A synthetic plan: movement, specialists matched to this condition by their specialty, and supportive affirmations."
        action={
          <Badge tone="ai" icon="zap">
            /api/diseases/:slug/care-plan
          </Badge>
        }
      />

      <div className="ds-careplan__stats">
        {[
          { v: plan.exercises.length, k: "Exercises", icon: "footprints" as const },
          { v: plan.topDoctors.length, k: "Specialists", icon: "stethoscope" as const },
          { v: plan.affirmations.length, k: "Affirmations", icon: "heart-handshake" as const },
          { v: "Daily", k: "Plan refresh", icon: "refresh-cw" as const }
        ].map((s) => (
          <div key={s.k} className="ds-careplan__stat">
            <span className="ds-careplan__stat-ico" aria-hidden>
              <Icon name={s.icon} size={16} />
            </span>
            <span className="ds-careplan__stat-v ds-num">{s.v}</span>
            <span className="ds-careplan__stat-k">{s.k}</span>
          </div>
        ))}
      </div>

      <h3 className="ds-careplan__h">
        <Icon name="footprints" size={17} /> Exercises
      </h3>
      <div className="ds-careplan__grid ds-stagger">
        {plan.exercises.map((e, i) => {
          const it = INTENSITY[e.intensity] ?? INTENSITY.low!;
          return (
            <article key={e.name} className="ds-careplan__card" style={{ ["--ds-i" as string]: i }}>
              <div className="ds-row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
                <h4 className="ds-careplan__card-t">{e.name}</h4>
                <Badge tone={it.tone} size="sm">
                  {it.label}
                </Badge>
              </div>
              <p className="ds-careplan__card-b">{e.description}</p>
              <div className="ds-careplan__card-f">
                <Icon name="clock" size={14} /> {e.frequency}
              </div>
              {e.cautions.length ? (
                <div className="ds-careplan__caution">
                  <Icon name="triangle-alert" size={13} /> {e.cautions.join(" · ")}
                </div>
              ) : null}
            </article>
          );
        })}
      </div>

      <h3 className="ds-careplan__h">
        <Icon name="stethoscope" size={17} /> Specialists
        <Badge tone="outline" size="sm">
          Matched by specialty
        </Badge>
      </h3>
      {noSpecialists ? (
        <div className="ds-callout ds-callout--info" data-testid="careplan-no-specialists">
          <Icon name="info" size={17} />
          <div>
            <strong>No matching specialist listed.</strong> {noSpecialistNote}
          </div>
        </div>
      ) : (
        <div className="ds-careplan__grid">
          {plan.topDoctors.map((d) => (
            <button key={d.name} type="button" className="ds-careplan__doc" onClick={() => setDoctor(d)}>
              <span className="ds-avatar" style={{ ["--av" as string]: "44px" }} aria-hidden>
                {initials(d.name.replace(/^Dr\.?\s*/i, ""))}
              </span>
              <span style={{ minWidth: 0, flex: 1, textAlign: "left" }}>
                <span className="ds-careplan__doc-n">{d.name}</span>
                <span className="ds-careplan__doc-s">{d.specialty}</span>
                <span className="ds-careplan__doc-h">
                  <Icon name="hospital" size={13} /> {d.hospital.name} · {d.hospital.city}
                </span>
                <span className="ds-row" style={{ gap: 8, marginTop: 10, justifyContent: "space-between" }}>
                  <Badge tone="forest" size="sm" icon="award">
                    {d.yearsOfExperience} yrs
                  </Badge>
                  <span className="ds-careplan__doc-go">
                    View profile <Icon name="arrow-right" size={14} />
                  </span>
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
      {showMedicationNoteInBody ? (
        <div className="ds-callout ds-callout--sage" style={{ marginTop: 12 }} data-testid="careplan-medication-note-body">
          <Icon name="pill" size={17} />
          <div>{medicationNote}</div>
        </div>
      ) : null}

      <h3 className="ds-careplan__h">
        <Icon name="sparkles" size={17} /> Positive affirmations
      </h3>
      <div className="ds-careplan__grid">
        {plan.affirmations.map((a) => (
          <figure key={a.theme + a.statement} className="ds-careplan__aff">
            <span className="ds-careplan__aff-k">
              <Icon name={AFFIRMATION_ICON[a.theme.toLowerCase()] ?? "sparkles"} size={14} /> {a.theme}
            </span>
            <blockquote>“{a.statement}”</blockquote>
          </figure>
        ))}
      </div>

      {disclaimers.length ? (
        <div className="ds-callout ds-callout--warning" style={{ marginTop: 22 }}>
          <Icon name="info" size={17} />
          <ul className="ds-careplan__disc">
            {disclaimers.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <Modal
        open={doctor != null}
        onClose={() => setDoctor(null)}
        title={doctor?.name ?? ""}
        description={doctor ? `${doctor.specialty} · ${doctor.hospital.name}, ${doctor.hospital.city}, ${doctor.hospital.country}` : undefined}
        icon="stethoscope"
        width={720}
        footer={
          <Button variant="secondary" onClick={() => setDoctor(null)}>
            Close
          </Button>
        }
      >
        {doctor ? (
          <div className="ds-stack" style={{ ["--ds-gap" as string]: "16px" }}>
            <p className="ds-callout ds-callout--sage" style={{ display: "block" }}>
              {doctor.bio}
            </p>
            <div className="ds-careplan__stats ds-careplan__stats--3">
              <div className="ds-careplan__stat">
                <span className="ds-careplan__stat-v ds-num">{doctor.yearsOfExperience}</span>
                <span className="ds-careplan__stat-k">Years of experience</span>
              </div>
              <div className="ds-careplan__stat">
                <span className="ds-careplan__stat-v ds-num">{showMedicines ? doctor.medications.length : 0}</span>
                <span className="ds-careplan__stat-k">Medications listed</span>
              </div>
              <div className="ds-careplan__stat">
                <span className="ds-careplan__stat-v" style={{ fontSize: 18 }}>
                  {doctor.hospital.city}
                </span>
                <span className="ds-careplan__stat-k">Location</span>
              </div>
            </div>
            {showMedicines ? (
              <>
                <div className="ds-row" style={{ justifyContent: "space-between" }}>
                  <span className="ds-eyebrow">Generated medication list: not prescribed by this clinician</span>
                  <Badge tone="danger" size="sm" icon="triangle-alert">
                    Illustrative only
                  </Badge>
                </div>
                <div className="ds-table-wrap" style={{ maxHeight: 340 }}>
                  <table className="ds-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Medication</th>
                        <th>Dose · schedule</th>
                        <th>Rationale</th>
                      </tr>
                    </thead>
                    <tbody>
                      {doctor.medications.map((m, j) => (
                        <tr key={m.name + j}>
                          <td className="ds-faint">{j + 1}</td>
                          <td>
                            <b style={{ fontWeight: 600 }}>{m.name}</b>
                            {m.cautions.length ? (
                              <div className="ds-field__error" style={{ marginTop: 3 }}>
                                <Icon name="triangle-alert" size={12} /> {m.cautions.join(", ")}
                              </div>
                            ) : null}
                          </td>
                          <td>
                            {m.dose} · {m.schedule}
                          </td>
                          <td className="ds-muted">{m.rationale}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <p className="ds-callout ds-callout--sage" style={{ display: "block" }} data-testid="careplan-medication-note">
                {medicationNote}
              </p>
            )}
            <p className="ds-tiny">Medication names are illustrative only and are not clinical advice. Never start or stop a medication without your treating doctor.</p>
          </div>
        ) : null}
      </Modal>
    </section>
  );
}
