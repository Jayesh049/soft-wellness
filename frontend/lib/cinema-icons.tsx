/** Small gold-line icons for cinema callout cards. */
import type { BodyMapSlug } from "./body-map-data";

const svgProps = {
  width: 16,
  height: 16,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true as const
};

export function cinemaOrganIcon(slug: string, partId?: string) {
  const key = partId ? `${slug}:${partId}` : slug;
  switch (key) {
    case "brain":
      return (
        <svg {...svgProps}>
          <path d="M9 4a4 4 0 0 0-4 4v3a3 3 0 0 0 2 2.8V18a2 2 0 0 0 2 2h1" />
          <path d="M15 4a4 4 0 0 1 4 4v3a3 3 0 0 1-2 2.8V18a2 2 0 0 1-2 2h-1" />
          <path d="M12 4v16" />
        </svg>
      );
    case "eyes":
      return (
        <svg {...svgProps}>
          <path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z" />
          <circle cx="12" cy="12" r="2.5" />
        </svg>
      );
    case "thyroid":
      return (
        <svg {...svgProps}>
          <path d="M8 8c-2 1-3 3-3 5 0 3 2 5 5 5h4c3 0 5-2 5-5 0-2-1-4-3-5" />
          <path d="M12 3v5" />
        </svg>
      );
    case "lungs":
      return (
        <svg {...svgProps}>
          <path d="M12 6v12" />
          <path d="M12 8c-2-2-6-2-7 2-1 4 2 8 5 8 1 0 2-1 2-2" />
          <path d="M12 8c2-2 6-2 7 2 1 4-2 8-5 8-1 0-2-1-2-2" />
        </svg>
      );
    case "heart":
      return (
        <svg {...svgProps}>
          <path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2 4 4 0 0 1 7 2c0 5.5-7 10-7 10z" />
        </svg>
      );
    case "blood":
    case "blood:rbc":
    case "blood:wbc":
    case "blood:platelets":
    case "blood:plasma":
      return (
        <svg {...svgProps}>
          <path d="M12 3c-3.5 4.5-6 7.5-6 11a6 6 0 0 0 12 0c0-3.5-2.5-6.5-6-11z" />
        </svg>
      );
    case "immune":
      return (
        <svg {...svgProps}>
          <path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6l7-3z" />
        </svg>
      );
    case "liver":
      return (
        <svg {...svgProps}>
          <path d="M4 12c0-4 3-7 8-7 2 0 4 .5 6 2 2 1.5 3 3.5 2 6-1 3-4 5-8 5H8c-2 0-4-1-4-4z" />
        </svg>
      );
    case "gallbladder":
      return (
        <svg {...svgProps}>
          <path d="M10 4c0 2 1 3 2 4s2 2 2 4a4 4 0 1 1-8 0c0-2 1-3 2-4s2-2 2-4z" />
        </svg>
      );
    case "stomach":
      return (
        <svg {...svgProps}>
          <path d="M9 5c2 0 3 1 3 3v2c0 2 1 3 3 4 2 1 3 3 2 5-1 2-4 3-7 2s-5-3-5-6c0-4 2-7 4-10z" />
        </svg>
      );
    case "pancreas":
      return (
        <svg {...svgProps}>
          <path d="M4 14c2-4 5-6 9-6 3 0 5 1 7 3" />
          <path d="M6 16c2-2 4-3 7-3s5 1 7 3" />
        </svg>
      );
    case "kidney":
    case "kidney:left-kidney":
    case "kidney:right-kidney":
      return (
        <svg {...svgProps}>
          <path d="M8 6c-2 1-3 3-3 5 0 4 2 7 4 7s3-2 3-5c0-3-1-5-2-6" />
          <path d="M16 6c2 1 3 3 3 5 0 4-2 7-4 7s-3-2-3-5c0-3 1-5 2-6" />
        </svg>
      );
    case "kidney:bladder":
      return (
        <svg {...svgProps}>
          <path d="M8 10c0-2 2-4 4-4s4 2 4 4c0 5-2 8-4 9-2-1-4-4-4-9z" />
        </svg>
      );
    case "kidney:ureters":
      return (
        <svg {...svgProps}>
          <path d="M9 4v12" />
          <path d="M15 4v12" />
          <path d="M9 16c0 2 1.5 4 3 4s3-2 3-4" />
        </svg>
      );
    case "kidney:adrenals":
      return (
        <svg {...svgProps}>
          <ellipse cx="8" cy="10" rx="3" ry="4" />
          <ellipse cx="16" cy="10" rx="3" ry="4" />
        </svg>
      );
    case "intestines":
      return (
        <svg {...svgProps}>
          <path d="M7 6c3 0 3 3 6 3s3-3 6-3" />
          <path d="M7 12c3 0 3 3 6 3s3-3 6-3" />
          <path d="M7 18c3 0 3-3 6-3s3 3 6 3" />
        </svg>
      );
    case "hormones":
      return (
        <svg {...svgProps}>
          <circle cx="8" cy="12" r="2.5" />
          <circle cx="16" cy="8" r="2" />
          <circle cx="16" cy="16" r="2" />
          <path d="M10.2 11l3.5-2.2M10.2 13l3.5 2.2" />
        </svg>
      );
    case "reproductive":
    case "reproductive:penis":
    case "reproductive:testes":
    case "reproductive:prostate":
    case "reproductive:scrotum":
    case "reproductive:seminal":
      return (
        <svg {...svgProps}>
          <circle cx="10" cy="10" r="3.5" />
          <path d="M13 13l6 6" />
          <path d="M16 19h3v-3" />
        </svg>
      );
    case "reproductive:uterus":
    case "reproductive:ovaries":
    case "reproductive:cervix":
    case "reproductive:vagina":
    case "reproductive:cycle":
    case "reproductive:fallopian":
      return (
        <svg {...svgProps}>
          <path d="M12 20c-4-3-6-6-6-9a4 4 0 0 1 8 0c0 1 .3 2 1 3" />
          <circle cx="7" cy="8" r="2" />
          <circle cx="17" cy="8" r="2" />
        </svg>
      );
    case "breasts":
      return (
        <svg {...svgProps}>
          <path d="M6 14a4 4 0 0 1 8 0" />
          <path d="M10 14a4 4 0 0 1 8 0" />
          <circle cx="10" cy="14" r="1" />
          <circle cx="14" cy="14" r="1" />
        </svg>
      );
    case "muscles":
      return (
        <svg {...svgProps}>
          <path d="M8 8c2-2 4-2 6 0l2 2c1 1 1 3 0 4l-3 3c-1 1-3 1-4 0L6 14c-1-1-1-3 0-4l2-2z" />
        </svg>
      );
    case "bone":
      return (
        <svg {...svgProps}>
          <path d="M7 8a2 2 0 1 1-2-2 2 2 0 0 1 2 2zm12 10a2 2 0 1 1-2-2 2 2 0 0 1 2 2z" />
          <path d="M8.5 9.5l7 7" />
        </svg>
      );
    case "joints":
      return (
        <svg {...svgProps}>
          <circle cx="8" cy="8" r="3" />
          <circle cx="16" cy="16" r="3" />
          <path d="M10.2 10.2l3.6 3.6" />
        </svg>
      );
    case "skin":
      return (
        <svg {...svgProps}>
          <path d="M5 16c2-4 5-7 7-8 2 1 5 4 7 8" />
          <path d="M5 18h14" />
        </svg>
      );
    default:
      return (
        <svg {...svgProps}>
          <circle cx="12" cy="12" r="7" />
        </svg>
      );
  }
}

export function cinemaIconForSlug(slug: BodyMapSlug | string, partId?: string) {
  return cinemaOrganIcon(slug, partId);
}
