type IconProps = { className?: string; size?: number };

export function OrganIconLarge({
  organSlug,
  size = 120,
  className
}: IconProps & { organSlug: string }) {
  const s = size;
  switch (organSlug) {
    case "liver":
      return (
        <svg className={className} width={s} height={s * 0.7} viewBox="0 0 120 84" aria-hidden>
          <path
            d="M20 50 Q10 20 50 15 Q90 8 105 35 Q115 55 95 70 Q70 82 40 75 Q15 68 20 50Z"
            fill="#8B2942"
            stroke="#5c1a2b"
            strokeWidth="2"
          />
        </svg>
      );
    case "kidney":
      return (
        <svg className={className} width={s} height={s * 0.65} viewBox="0 0 120 78" aria-hidden>
          <ellipse cx="38" cy="39" rx="28" ry="34" fill="#9B2335" stroke="#6b1825" strokeWidth="2" />
          <ellipse cx="82" cy="39" rx="28" ry="34" fill="#9B2335" stroke="#6b1825" strokeWidth="2" />
        </svg>
      );
    case "heart":
      return (
        <svg className={className} width={s} height={s} viewBox="0 0 100 100" aria-hidden>
          <path
            d="M50 88 C20 60 5 45 5 28 C5 12 18 5 32 12 C42 18 50 28 50 28 C50 28 58 18 68 12 C82 5 95 12 95 28 C95 45 80 60 50 88Z"
            fill="#C41E3A"
            stroke="#8B1528"
            strokeWidth="2"
          />
        </svg>
      );
    case "pancreas":
      return (
        <svg className={className} width={s} height={s * 0.35} viewBox="0 0 120 42" aria-hidden>
          <path
            d="M8 28 Q40 8 112 22 Q100 38 60 35 Q20 32 8 28Z"
            fill="#E8B84A"
            stroke="#b8922e"
            strokeWidth="2"
          />
        </svg>
      );
    case "thyroid":
      return (
        <svg className={className} width={s * 0.8} height={s * 0.5} viewBox="0 0 80 50" aria-hidden>
          <path
            d="M10 25 Q40 5 70 25 Q40 45 10 25Z"
            fill="#C97B5A"
            stroke="#8f5640"
            strokeWidth="2"
          />
        </svg>
      );
    case "lungs":
      return (
        <svg className={className} width={s} height={s * 0.85} viewBox="0 0 100 85" aria-hidden>
          <ellipse cx="30" cy="42" rx="24" ry="38" fill="#B83248" stroke="#7a2230" strokeWidth="2" />
          <ellipse cx="70" cy="42" rx="24" ry="38" fill="#B83248" stroke="#7a2230" strokeWidth="2" />
        </svg>
      );
    case "blood":
      return (
        <svg className={className} width={s} height={s} viewBox="0 0 80 80" aria-hidden>
          <circle cx="40" cy="40" r="32" fill="#C41E3A" stroke="#8B1528" strokeWidth="2" />
          <path d="M28 40 L38 50 L54 30" stroke="#fff" strokeWidth="4" fill="none" strokeLinecap="round" />
        </svg>
      );
    case "bone":
      return (
        <svg className={className} width={s * 0.5} height={s} viewBox="0 0 50 100" aria-hidden>
          <rect x="18" y="8" width="14" height="84" rx="6" fill="#E8DCC8" stroke="#b8a890" strokeWidth="2" />
          <circle cx="25" cy="12" r="10" fill="#E8DCC8" stroke="#b8a890" strokeWidth="2" />
        </svg>
      );
    default:
      return (
        <svg className={className} width={s} height={s} viewBox="0 0 80 80" aria-hidden>
          <circle cx="40" cy="40" r="30" fill="rgba(148,163,184,0.3)" stroke="#94a3b8" strokeWidth="2" />
        </svg>
      );
  }
}

/** Small icon inside body-diagram callout circles */
export function OrganIconMini({ organSlug }: { organSlug: string }) {
  return <OrganIconLarge organSlug={organSlug} size={36} />;
}
