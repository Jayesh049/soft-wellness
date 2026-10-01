import { Skeleton } from "../../components/ds/States";

/** In-shell route skeleton — navigation stays put while the next page streams in. */
export default function Loading() {
  return (
    <div role="status" aria-live="polite" aria-label="Loading page">
      <span className="ds-visually-hidden">Loading…</span>
      <div style={{ display: "grid", gap: 12, maxWidth: 640, marginBottom: 36 }}>
        <Skeleton w={120} h={11} />
        <Skeleton w="70%" h={38} r={10} />
        <Skeleton w="92%" h={14} />
      </div>
      <div className="ds-grid" style={{ ["--ds-cols" as string]: 4, marginBottom: 28 }}>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="ds-card ds-card--pad" style={{ display: "grid", gap: 12 }}>
            <Skeleton w={64} h={28} r={8} />
            <Skeleton w="60%" h={12} />
            <Skeleton w="85%" h={10} />
          </div>
        ))}
      </div>
      <div className="ds-grid" style={{ ["--ds-cols" as string]: 3 }}>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="ds-card" style={{ overflow: "hidden" }}>
            <Skeleton h={150} r={0} />
            <div style={{ padding: 18, display: "grid", gap: 10 }}>
              <Skeleton w="55%" h={16} />
              <Skeleton h={11} />
              <Skeleton w="40%" h={11} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
