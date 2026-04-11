"use client";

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

/**
 * Renders a streamed assistant text part as real markdown while preserving
 * interactive `<cite>` pills and clickable `<followups>` suggestion chips.
 *
 * Strategy: extract the trailing `<followups>` block (if any) and render it
 * separately. Pass the remaining text — which may contain `<cite>` HTML tags
 * inline with markdown — through react-markdown with `rehype-raw` so the
 * HTML survives, then map the `cite` element to our `CitePill` component.
 * This gives us proper heading/list/bold/code rendering AND interactive
 * citations in one pass.
 */
export function CitedMessage({ text, onFollowupClick }: Props) {
  // Pull out the followups tag so it doesn't bleed into the rendered body.
  let body = text;
  let followups: string[] | null = null;
  const fMatch = body.match(FOLLOWUPS_RE);
  if (fMatch && typeof fMatch.index === "number") {
    const raw = fMatch[1].trim();
    if (raw.length > 0) {
      followups = raw
        .split("|")
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
    }
    body = (
      body.slice(0, fMatch.index) + body.slice(fMatch.index + fMatch[0].length)
    ).trimEnd();
  }

  return (
    <div className="fade-in-up space-y-3 text-sm leading-relaxed">
      <div className="prose prose-sm dark:prose-invert max-w-none prose-headings:mb-2 prose-headings:mt-4 prose-p:my-2 prose-ul:my-2 prose-ol:my-2 prose-li:my-0.5 prose-pre:my-2 prose-code:before:content-none prose-code:after:content-none">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          rehypePlugins={[rehypeRaw]}
          components={MARKDOWN_COMPONENTS}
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

// react-markdown v10 passes HTML attributes as lowercase React props on
// custom element components. rehype-raw parses `<cite doc="N" chunk="N"
// quote="...">inner</cite>` and hands them through.
const MARKDOWN_COMPONENTS: Components = {
  // @ts-expect-error — `cite` is not in the default Components map, but
  // react-markdown accepts arbitrary HTML tag keys when rehype-raw is in use.
  cite({ doc, chunk, quote, children }) {
    const docId = Number(doc);
    const chunkId = Number(chunk);
    if (!Number.isFinite(docId) || !Number.isFinite(chunkId)) {
      return <>{children}</>;
    }
    return (
      <CitePill
        docId={docId}
        chunkId={chunkId}
        quote={typeof quote === "string" ? quote : null}
      >
        {children}
      </CitePill>
    );
  },
};
