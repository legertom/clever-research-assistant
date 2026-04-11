"use client";

import { parseCitations } from "@/app/lib/parseCitations";
import { CitePill } from "./CitePill";

type Props = {
  text: string;
  /**
   * Called when the user clicks a follow-up suggestion chip. Receives the
   * raw question text which should be sent as a new user message.
   */
  onFollowupClick?: (question: string) => void;
};

/**
 * Renders a streamed assistant text part, replacing any `<cite>` tags with
 * interactive `<CitePill>` components and any trailing `<followups>` tag
 * with clickable suggestion chips. Plain text is rendered with
 * `whitespace-pre-wrap` so newlines from the model survive.
 */
export function CitedMessage({ text, onFollowupClick }: Props) {
  const segments = parseCitations(text);
  return (
    <div className="fade-in-up space-y-3 text-sm leading-relaxed">
      <div className="whitespace-pre-wrap">
        {segments.map((seg, i) => {
          if (seg.type === "text") {
            return <span key={i}>{seg.text}</span>;
          }
          if (seg.type === "cite") {
            return (
              <CitePill
                key={i}
                docId={seg.docId}
                chunkId={seg.chunkId}
                quote={seg.quote}
              >
                {seg.inner}
              </CitePill>
            );
          }
          return null;
        })}
      </div>
      {segments.map((seg, i) => {
        if (seg.type !== "followups") return null;
        return (
          <div key={`f-${i}`} className="flex flex-wrap gap-2 pt-1">
            {seg.questions.map((q) => (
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
        );
      })}
    </div>
  );
}
