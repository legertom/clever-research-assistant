"use client";

import { useMemo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";
import type { Components } from "react-markdown";
import { CitePill } from "./CitePill";

type Props = {
  text: string;
  /**
   * Called when the user clicks a follow-up suggestion chip. Receives the
   * raw question text which should be sent as a new user message.
   */
  onFollowupClick?: (question: string) => void;
};

const FOLLOWUPS_RE = /<followups>([\s\S]*?)<\/followups>/;
const CITE_TAG_RE = /<cite\b([^>]*)>/g;

/**
 * Renders a streamed assistant text part as real markdown while keeping
 * `<cite>` claims inline and attaching a compact numbered superscript pill
 * at the end of each cited phrase. Also extracts a trailing `<followups>`
 * tag and renders it as clickable suggestion chips below the body.
 *
 * Numbering: every unique (doc, chunk) pair gets a sequential number 1..N
 * in the order they first appear in the message. Repeated citations of the
 * same chunk reuse the same number — like footnotes in a paper.
 */
export function CitedMessage({ text, onFollowupClick }: Props) {
  // Parse body + followups + citation numbers in one pass. We keep this
  // in a single useMemo so React Compiler can track it cleanly.
  const { body, followups, citeNumbers } = useMemo(() => {
    let parsedBody = text;
    let parsedFollowups: string[] | null = null;
    const fMatch = parsedBody.match(FOLLOWUPS_RE);
    if (fMatch && typeof fMatch.index === "number") {
      const raw = fMatch[1].trim();
      if (raw.length > 0) {
        parsedFollowups = raw
          .split("|")
          .map((s) => s.trim())
          .filter((s) => s.length > 0);
      }
      parsedBody = (
        parsedBody.slice(0, fMatch.index) +
        parsedBody.slice(fMatch.index + fMatch[0].length)
      ).trimEnd();
    }

    // Walk the body to build { "docId:chunkId" -> n } so every unique
    // chunk gets a stable number and repeats share it.
    const nums = new Map<string, number>();
    let next = 1;
    for (const m of parsedBody.matchAll(CITE_TAG_RE)) {
      const attrs = m[1];
      const docM = attrs.match(/doc="(\d+)"/);
      const chunkM = attrs.match(/chunk="(\d+)"/);
      if (!docM || !chunkM) continue;
      const key = `${docM[1]}:${chunkM[1]}`;
      if (!nums.has(key)) {
        nums.set(key, next);
        next++;
      }
    }

    return {
      body: parsedBody,
      followups: parsedFollowups,
      citeNumbers: nums,
    };
  }, [text]);

  const markdownComponents = useMemo<Components>(
    () => ({
      // @ts-expect-error — `cite` is not in the default Components map, but
      // react-markdown accepts arbitrary HTML tag keys when rehype-raw is in use.
      cite({ doc, chunk, quote, children }) {
        const docId = Number(doc);
        const chunkId = Number(chunk);
        if (!Number.isFinite(docId) || !Number.isFinite(chunkId)) {
          return <>{children}</>;
        }
        const n = citeNumbers.get(`${docId}:${chunkId}`) ?? 0;
        return (
          <>
            <span className="border-b border-dotted border-zinc-400/70 dark:border-zinc-500/70">
              {children}
            </span>
            <CitePill
              docId={docId}
              chunkId={chunkId}
              quote={typeof quote === "string" ? quote : null}
              number={n}
            />
          </>
        );
      },
    }),
    [citeNumbers],
  );

  return (
    <div className="fade-in-up space-y-3 text-sm leading-relaxed">
      <div className="prose prose-sm dark:prose-invert max-w-none prose-headings:mb-2 prose-headings:mt-4 prose-p:my-2 prose-ul:my-2 prose-ol:my-2 prose-li:my-0.5 prose-pre:my-2 prose-code:before:content-none prose-code:after:content-none">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          rehypePlugins={[rehypeRaw]}
          components={markdownComponents}
        >
          {body}
        </ReactMarkdown>
      </div>
      {followups && followups.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {followups.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => onFollowupClick?.(q)}
              className="group inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-700 shadow-sm transition-all hover:-translate-y-px hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-blue-800 dark:hover:bg-blue-950/50 dark:hover:text-blue-300"
            >
              <span className="text-blue-500 transition-transform group-hover:translate-x-0.5">
                →
              </span>
              {q}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
