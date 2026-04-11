/**
 * Parse a piece of streamed assistant text that may contain:
 *
 * 1. Inline citation tags:
 *    <cite doc="5" chunk="42" quote="OAuth 2.0">OAuth 2.0</cite>
 *
 * 2. A trailing follow-up suggestions tag:
 *    <followups>Question one?|Question two?|Question three?</followups>
 *
 * Returns an array of segments the UI can render. Plain text becomes
 * `{ type: "text" }`; each matched citation tag becomes `{ type: "cite" }`;
 * follow-ups become `{ type: "followups" }`. Partial tags that arrive
 * mid-stream (e.g. an unclosed `<cite` at the end) are emitted as plain
 * text so the UI never blanks content while waiting for the closing tag.
 */

export type CiteSegment =
  | { type: "text"; text: string }
  | {
      type: "cite";
      docId: number;
      chunkId: number;
      quote: string | null;
      inner: string;
    }
  | { type: "followups"; questions: string[] };

const CITE_RE =
  /<cite\s+doc="(\d+)"\s+chunk="(\d+)"(?:\s+quote="([^"]*)")?\s*>([\s\S]*?)<\/cite>/g;

const FOLLOWUPS_RE = /<followups>([\s\S]*?)<\/followups>/;

export function parseCitations(text: string): CiteSegment[] {
  // Strip the trailing followups block first so it doesn't get emitted as
  // stray text. We emit it as its own segment at the end.
  let followups: string[] | null = null;
  let body = text;
  const fMatch = FOLLOWUPS_RE.exec(body);
  if (fMatch) {
    const raw = fMatch[1].trim();
    if (raw.length > 0) {
      followups = raw
        .split("|")
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
    }
    body = (body.slice(0, fMatch.index) + body.slice(fMatch.index + fMatch[0].length)).trimEnd();
  }

  const segments: CiteSegment[] = [];
  let lastIndex = 0;
  for (const match of body.matchAll(CITE_RE)) {
    const startPos = match.index ?? 0;
    if (startPos > lastIndex) {
      segments.push({ type: "text", text: body.slice(lastIndex, startPos) });
    }
    segments.push({
      type: "cite",
      docId: Number(match[1]),
      chunkId: Number(match[2]),
      quote: match[3] ?? null,
      inner: match[4],
    });
    lastIndex = startPos + match[0].length;
  }
  if (lastIndex < body.length) {
    segments.push({ type: "text", text: body.slice(lastIndex) });
  }
  if (followups && followups.length > 0) {
    segments.push({ type: "followups", questions: followups });
  }
  return segments;
}
