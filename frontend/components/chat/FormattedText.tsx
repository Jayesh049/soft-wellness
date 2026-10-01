import { Fragment, type ReactNode } from "react";

/**
 * Minimal, safe formatter for assistant answers: paragraphs, bullet and numbered
 * lists, short headings, **bold**, *italic*, `code` and http(s) links.
 * Builds React elements only — never injects HTML.
 */

type Block =
  | { kind: "p"; lines: string[] }
  | { kind: "ul"; items: string[] }
  | { kind: "ol"; items: string[]; start: number }
  | { kind: "h"; text: string };

const BULLET = /^\s*(?:[*•\-–]|•)\s+(.*)$/;
const NUMBERED = /^\s*(\d{1,2})[.)]\s+(.*)$/;
const HEADING = /^\s*#{1,4}\s+(.*)$/;

function toBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let para: string[] = [];

  const flushPara = () => {
    if (para.length) blocks.push({ kind: "p", lines: para });
    para = [];
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      flushPara();
      continue;
    }
    const h = line.match(HEADING);
    if (h) {
      flushPara();
      blocks.push({ kind: "h", text: h[1]!.replace(/\*\*/g, "").trim() });
      continue;
    }
    const b = line.match(BULLET);
    if (b) {
      flushPara();
      const last = blocks[blocks.length - 1];
      if (last?.kind === "ul") last.items.push(b[1]!);
      else blocks.push({ kind: "ul", items: [b[1]!] });
      continue;
    }
    const n = line.match(NUMBERED);
    if (n) {
      flushPara();
      const last = blocks[blocks.length - 1];
      if (last?.kind === "ol") last.items.push(n[2]!);
      else blocks.push({ kind: "ol", items: [n[2]!], start: Number(n[1]) || 1 });
      continue;
    }
    // Continuation of a list item (indented line right after a list).
    const last = blocks[blocks.length - 1];
    if (!para.length && /^\s{2,}\S/.test(raw) && (last?.kind === "ul" || last?.kind === "ol")) {
      last.items[last.items.length - 1] += ` ${line.trim()}`;
      continue;
    }
    para.push(line.trim());
  }
  flushPara();
  return blocks;
}

// Underscore emphasis is deliberately unsupported: env names like GROQ_API_KEY must survive.
const INLINE = /(\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s)<>]+|(?<![\w*])\*[^*\s][^*\n]*?\*(?![\w*]))/g;

function inline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(INLINE)) {
    const tok = m[0];
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const key = `${keyBase}-${i++}`;
    if (tok.startsWith("**")) {
      out.push(<strong key={key}>{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith("`")) {
      out.push(
        <code key={key} className="ds-inline-code">
          {tok.slice(1, -1)}
        </code>
      );
    } else if (tok.startsWith("[")) {
      const mm = tok.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
      if (mm) {
        out.push(
          <a key={key} href={mm[2]} target="_blank" rel="noopener noreferrer" className="ds-link">
            {mm[1]}
          </a>
        );
      } else out.push(tok);
    } else if (tok.startsWith("http")) {
      // Trailing punctuation belongs to the sentence, not the URL.
      const url = tok.replace(/[.,;:!?]+$/, "");
      const rest = tok.slice(url.length);
      let label = url;
      try {
        const u = new URL(url);
        label = `${u.hostname.replace(/^www\./, "")}${u.pathname.length > 1 ? u.pathname : ""}`;
        if (label.length > 48) label = `${label.slice(0, 46)}…`;
      } catch {
        /* keep raw */
      }
      out.push(
        <a key={key} href={url} target="_blank" rel="noopener noreferrer" className="ds-link">
          {label}
        </a>
      );
      if (rest) out.push(rest);
    } else {
      out.push(<em key={key}>{tok.slice(1, -1)}</em>);
    }
    last = at + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function FormattedText({ text }: { text: string }) {
  const blocks = toBlocks(text);
  return (
    <div className="ds-md">
      {blocks.map((b, i) => {
        if (b.kind === "h") return <h4 key={i}>{inline(b.text, `h${i}`)}</h4>;
        if (b.kind === "ul")
          return (
            <ul key={i}>
              {b.items.map((it, j) => (
                <li key={j}>{inline(it, `u${i}-${j}`)}</li>
              ))}
            </ul>
          );
        if (b.kind === "ol")
          return (
            <ol key={i} start={b.start}>
              {b.items.map((it, j) => (
                <li key={j}>{inline(it, `o${i}-${j}`)}</li>
              ))}
            </ol>
          );
        return (
          <p key={i}>
            {b.lines.map((l, j) => (
              <Fragment key={j}>
                {j > 0 ? <br /> : null}
                {inline(l, `p${i}-${j}`)}
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}
