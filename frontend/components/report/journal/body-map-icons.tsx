/** Minimal line-art organ icons — vitalyze reference style. */
import type { BodyMapSlug } from "../../../lib/body-map-data";

const stroke = "#4a5d4e";

export function OrganLineIcon({ slug, size = 20 }: { slug: BodyMapSlug | string; size?: number }) {
  const s = size;
  const common = { width: s, height: s, viewBox: "0 0 24 24", fill: "none", stroke, strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

  switch (slug) {
    case "brain":
      return (
        <svg {...common} aria-hidden>
          <path d="M12 4c-2 0-3.5 1.2-4 3-.8-.3-2 .2-2 2.2 0 1.2.6 2 1.5 2.3C6.8 13.5 8 16 12 16s5.2-2.5 5.5-4.5c.9-.3 1.5-1.1 1.5-2.3 0-2-1.2-2.5-2-2.2-.5-1.8-2-3-4-3z" />
          <path d="M12 8v5M10 10h4" />
        </svg>
      );
    case "eyes":
      return (
        <svg {...common} aria-hidden>
          <ellipse cx="8.5" cy="12" rx="3" ry="2.2" />
          <ellipse cx="15.5" cy="12" rx="3" ry="2.2" />
          <circle cx="8.5" cy="12" r="1" fill={stroke} stroke="none" />
          <circle cx="15.5" cy="12" r="1" fill={stroke} stroke="none" />
        </svg>
      );
    case "thyroid":
      return (
        <svg {...common} aria-hidden>
          <path d="M8 13c0-2 1.8-4 4-4s4 2 4 4" />
          <path d="M6 13h12M12 9v8" />
        </svg>
      );
    case "lungs":
      return (
        <svg {...common} aria-hidden>
          <path d="M12 6v12M12 8c-2.5 0-4 2-4 5s1.5 5 4 5 4-2 4-5-1.5-5-4-5z" />
        </svg>
      );
    case "heart":
      return (
        <svg {...common} aria-hidden>
          <path d="M12 20s-6-4-6-9a3.5 3.5 0 0 1 6-2 3.5 3.5 0 0 1 6 2c0 5-6 9-6 9z" />
          <path d="M10 11h4M12 9v4" strokeWidth={1.2} />
        </svg>
      );
    case "liver":
      return (
        <svg {...common} aria-hidden>
          <path d="M7 14c0-4 2.5-7 6-7 2 0 4 1.5 4 4 2 0 3 2 3 4s-2 4-5 4H9c-2.5 0-4-2-4-5z" />
        </svg>
      );
    case "pancreas":
      return (
        <svg {...common} aria-hidden>
          <path d="M6 12c2-3 5-4 8-3 2 .8 3 2.5 3 4.5s-1.5 3.5-4 4c-3 .5-5.5-1-7-5.5z" />
        </svg>
      );
    case "stomach":
      return (
        <svg {...common} aria-hidden>
          <path d="M10 6c3 0 5 2 5 5v4c0 3-2 5-5 5s-5-2-5-5V11c0-3 2-5 5-5z" />
        </svg>
      );
    case "kidney":
      return (
        <svg {...common} aria-hidden>
          <path d="M9 6c-2 0-3 2-3 5s1 5 3 5 2-2 3-5-1-3-3-5z" />
          <path d="M15 6c2 0 3 2 3 5s-1 5-3 5-2-2-3-5 1-3 3-5z" />
        </svg>
      );
    case "intestines":
      return (
        <svg {...common} aria-hidden>
          <path d="M8 8c3 0 4 2 4 4s-1 4-4 4M16 8c-3 0-4 2-4 4s1 4 4 4M10 16c2 2 4 2 6 0" />
        </svg>
      );
    case "reproductive":
      return (
        <svg {...common} aria-hidden>
          <circle cx="12" cy="10" r="3" />
          <path d="M12 13v7M9 17h6" />
        </svg>
      );
    case "hormones":
      return (
        <svg {...common} aria-hidden>
          <circle cx="12" cy="12" r="3" />
          <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" />
        </svg>
      );
    case "muscles":
      return (
        <svg {...common} aria-hidden>
          <path d="M8 8c0 4 2 8 4 8s4-4 4-8M6 14h12M9 18h6" />
          <path d="M10 6l2-2 2 2M10 20l2 2 2-2" strokeWidth={1.3} />
        </svg>
      );
    case "bone":
      return (
        <svg {...common} aria-hidden>
          <path d="M8 8l8 8M16 8l-8 8" strokeWidth={2.2} />
          <circle cx="8" cy="8" r="2" fill={stroke} stroke="none" />
          <circle cx="16" cy="8" r="2" fill={stroke} stroke="none" />
          <circle cx="8" cy="16" r="2" fill={stroke} stroke="none" />
          <circle cx="16" cy="16" r="2" fill={stroke} stroke="none" />
        </svg>
      );
    case "immune":
      return (
        <svg {...common} aria-hidden>
          <path d="M12 4l1.5 4.5L18 10l-4.5 1.5L12 16l-1.5-4.5L6 10l4.5-1.5z" />
        </svg>
      );
    case "blood":
      return (
        <svg {...common} aria-hidden>
          <path d="M12 4c-3 4-6 7-6 10a6 6 0 0 0 12 0c0-3-3-6-6-10z" />
        </svg>
      );
    default:
      return (
        <svg {...common} aria-hidden>
          <circle cx="12" cy="12" r="6" />
        </svg>
      );
  }
}
