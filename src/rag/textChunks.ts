export type ChunkWithOffsets = {
  text: string;
  /** Char offset of the chunk's first character in the normalized (\r\n→\n) input. */
  charStart: number;
  /** Char offset just past the chunk's last character. */
  charEnd: number;
  /** 1-based line numbers in the normalized input (≈ the source .txt file). */
  lineStart: number;
  lineEnd: number;
};

/**
 * chunkText with provenance — produces EXACTLY the same chunk texts as
 * chunkText (asserted by tests/test-chunk-offsets.ts) plus each chunk's
 * char/line position in the input, so citations can say "lines 1234–1260".
 */
export function chunkTextWithOffsets(raw: string, maxChars = 900): ChunkWithOffsets[] {
  const tFull = raw.replace(/\r\n/g, "\n");
  const leading = tFull.length - tFull.trimStart().length;
  const t = tFull.trim();
  if (!t) return [];

  // Newline index for offset→line lookups.
  const nl: number[] = [];
  for (let i = 0; i < tFull.length; i++) if (tFull.charCodeAt(i) === 10) nl.push(i);
  const lineOf = (offset: number): number => {
    let lo = 0,
      hi = nl.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (nl[mid]! < offset) lo = mid + 1;
      else hi = mid;
    }
    return lo + 1;
  };

  // Paragraphs with their real start offsets (mirrors t.split(/\n\n+/) + trim).
  type Para = { text: string; start: number; end: number };
  const paras: Para[] = [];
  const re = /\n\n+/g;
  let last = 0;
  const pushSeg = (seg: string, segStart: number) => {
    const trimmed = seg.trim();
    if (!trimmed) return;
    const lead = seg.length - seg.trimStart().length;
    const start = leading + segStart + lead;
    paras.push({ text: trimmed, start, end: start + trimmed.length });
  };
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    pushSeg(t.slice(last, m.index), last);
    last = re.lastIndex;
  }
  pushSeg(t.slice(last), last);

  const out: ChunkWithOffsets[] = [];
  let buf = "";
  let bufStart = -1;
  let bufEnd = -1;
  const flush = () => {
    const s = buf.trim();
    if (s.length) {
      out.push({
        text: s,
        charStart: bufStart,
        charEnd: bufEnd,
        lineStart: lineOf(bufStart),
        lineEnd: lineOf(Math.max(bufStart, bufEnd - 1))
      });
    }
    buf = "";
    bufStart = -1;
    bufEnd = -1;
  };

  for (const p of paras) {
    if ((buf + "\n\n" + p.text).length > maxChars && buf.length > 0) {
      flush();
    }
    if (p.text.length > maxChars) {
      for (let i = 0; i < p.text.length; i += maxChars) {
        const rawSlice = p.text.slice(i, i + maxChars);
        const slice = rawSlice.trim();
        if (slice.length) {
          const lead = rawSlice.length - rawSlice.trimStart().length;
          const start = p.start + i + lead;
          out.push({
            text: slice,
            charStart: start,
            charEnd: start + slice.length,
            lineStart: lineOf(start),
            lineEnd: lineOf(start + slice.length - 1)
          });
        }
      }
      continue;
    }
    if (buf.length) {
      buf = `${buf}\n\n${p.text}`;
      bufEnd = p.end;
    } else {
      buf = p.text;
      bufStart = p.start;
      bufEnd = p.end;
    }
  }
  flush();
  return out;
}

/** Split long text into overlapping chunks for embedding (simple paragraph-aware split). */
export function chunkText(raw: string, maxChars = 900): string[] {
  const t = raw.replace(/\r\n/g, "\n").trim();
  if (!t) return [];
  const paras = t.split(/\n\n+/).map((p) => p.trim()).filter(Boolean);
  const out: string[] = [];
  let buf = "";
  const flush = () => {
    const s = buf.trim();
    if (s.length) out.push(s);
    buf = "";
  };
  for (const p of paras) {
    if ((buf + "\n\n" + p).length > maxChars && buf.length > 0) {
      flush();
    }
    if (p.length > maxChars) {
      for (let i = 0; i < p.length; i += maxChars) {
        const slice = p.slice(i, i + maxChars).trim();
        if (slice.length) out.push(slice);
      }
      continue;
    }
    buf = buf.length ? `${buf}\n\n${p}` : p;
  }
  flush();
  return out;
}
