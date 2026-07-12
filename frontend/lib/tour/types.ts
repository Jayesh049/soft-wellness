/** Guided-tour data model. Tour definitions are pure data (no closures) so they
 *  are serialisable + unit-testable; surfaces pass navigation handlers at start. */
import type { SectionKey } from "../section-keys";

export type MascotKind = "apple" | "banana" | "grape" | "green" | "doctor";

export const MASCOT_KINDS: MascotKind[] = ["apple", "banana", "grape", "green", "doctor"];

export type TourPlacement = "auto" | "top" | "bottom" | "left" | "right";

export type TourStep = {
  /** CSS selector for the element to spotlight (e.g. `[data-tour="nav-doctors"]`, `.cr-row.abn`). */
  target: string;
  title: string;
  body: string;
  mascot: MascotKind;
  /** Optional bespoke section illustration shown in the bubble. */
  art?: SectionKey;
  placement?: TourPlacement;
  /** Spoken text for 🔊; defaults to `${title}. ${body}`. */
  narration?: string;
  /** Surface-specific navigation hint (panel/page key) run before the step shows. */
  navigate?: string;
  /** If the target isn't found, skip this step silently instead of centering. */
  optional?: boolean;
};

export type TourDef = {
  id: string;
  title: string;
  steps: TourStep[];
  /** Auto-run only the first time per browser (localStorage gate). */
  autoOnce?: boolean;
};

export type StartTourOptions = {
  /** Called with `step.navigate` before each step that declares one. */
  onNavigate?: (key: string) => void;
  /** Run even if this tour was already seen (used by the replay button). */
  force?: boolean;
};
