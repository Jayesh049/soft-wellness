/** Agents Assemble mark — a leaf whose midline is a pulse: technology with human care. */
export function BrandGlyph({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden focusable="false">
      <path
        d="M12 2.8c-4.6 3-7.2 6.9-7.2 10.8 0 4.3 3.2 7.6 7.2 7.6s7.2-3.3 7.2-7.6c0-3.9-2.6-7.8-7.2-10.8Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M5.6 14.1h3.1l1.4-2.9 2.3 5.6 1.5-3.6h4.5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function BrandMark({ size = 38 }: { size?: number }) {
  return (
    <span className="ds-brand__mark" style={size !== 38 ? { width: size, height: size } : undefined} aria-hidden>
      <BrandGlyph size={Math.round(size * 0.56)} />
    </span>
  );
}
