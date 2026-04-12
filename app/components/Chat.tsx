"use client";

import { useChat } from "@ai-sdk/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { CitedMessage } from "./CitedMessage";
import { useDocStore } from "@/app/providers/DocStore";

/**
 * Left-pane chat. Streams from /api/chat, renders assistant text through
 * <CitedMessage> so `<cite>` tags become interactive pills and any
 * `<followups>` tail becomes clickable suggestion chips.
 *
 * Also watches `selection` on the DocStore for select-to-ask: when the user
 * highlights text in the DocViewer, we prefill the composer with a
 * blockquote preamble and focus it.
 */
export function Chat() {
  const [input, setInput] = useState("");
  const { messages, sendMessage, status } = useChat();
  const { selection, setSelection } = useDocStore();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const isBusy = status === "submitted" || status === "streaming";

  // Select-to-ask: preamble the composer with the highlighted text.
  // This is a legit case of mirroring rare external state (a one-shot
  // selection event from the DocStore) into a local controlled input —
  // there is no way to express this without a setState inside an effect,
  // so we suppress the React 19 lint rule for this block.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!selection) return;
    const quoted = selection.text
      .split("\n")
      .map((line) => `> ${line}`)
      .join("\n");
    setInput((prev) => {
      const preamble = `${quoted}\n\n`;
      return prev.trim().length === 0 ? preamble : `${preamble}${prev}`;
    });
    const t = textareaRef.current;
    if (t) {
      t.focus();
      setTimeout(() => {
        const len = t.value.length;
        t.setSelectionRange(len, len);
      }, 0);
    }
    setSelection(null);
  }, [selection, setSelection]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Auto-scroll to bottom as messages stream in.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || isBusy) return;
    sendMessage({ text });
    setInput("");
  };

  const handleFollowupClick = useCallback(
    (question: string) => {
      if (isBusy) return;
      sendMessage({ text: question });
    },
    [isBusy, sendMessage],
  );

  const handleExampleClick = useCallback(
    (question: string) => {
      if (isBusy) return;
      sendMessage({ text: question });
    },
    [isBusy, sendMessage],
  );

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <header className="flex shrink-0 items-center gap-3 border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500 to-indigo-600 text-sm font-bold text-white shadow-sm">
          C
        </div>
        <div className="min-w-0">
          <h1 className="truncate text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Clever Research Assistant
          </h1>
          <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
            Dev docs + Support center · cited · no guessing
          </p>
        </div>
      </header>

      {/* Messages */}
      <div
        ref={scrollRef}
        className="flex-1 space-y-5 overflow-y-auto px-5 py-5"
      >
        {messages.length === 0 && <EmptyState onPick={handleExampleClick} />}

        {messages.map((message) => (
          <div key={message.id} className="space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
              {message.role === "user" ? "You" : "Assistant"}
            </div>
            {message.parts.map((part, i) => {
              const key = `${message.id}-${i}`;
              if (part.type === "text") {
                if (message.role === "user") {
                  return (
                    <div
                      key={key}
                      className="whitespace-pre-wrap rounded-lg bg-zinc-100 px-3 py-2 text-sm text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200"
                    >
                      {part.text}
                    </div>
                  );
                }
                return (
                  <CitedMessage
                    key={key}
                    text={part.text}
                    onFollowupClick={handleFollowupClick}
                  />
                );
              }
              if (part.type === "tool-searchDocs") {
                return (
                  <SearchDocsToolCall
                    key={key}
                    part={part as unknown as SearchDocsToolPart}
                  />
                );
              }
              return null;
            })}
          </div>
        ))}

        {isBusy &&
          messages[messages.length - 1]?.role === "user" && (
            <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
              <span className="inline-flex gap-1">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-blue-500" />
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-blue-500 [animation-delay:120ms]" />
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-blue-500 [animation-delay:240ms]" />
              </span>
              Thinking…
            </div>
          )}
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="shrink-0 border-t border-zinc-200 bg-white px-5 py-4 dark:border-zinc-800 dark:bg-zinc-900"
      >
        <div className="flex items-end gap-2 rounded-xl border border-zinc-300 bg-white px-3 py-2 shadow-sm transition-colors focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-100 dark:border-zinc-700 dark:bg-zinc-950 dark:focus-within:border-blue-600 dark:focus-within:ring-blue-950">
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSubmit(e);
              }
            }}
            placeholder="Ask about Clever…"
            disabled={isBusy}
            rows={2}
            className="flex-1 resize-none bg-transparent text-sm outline-none placeholder:text-zinc-400 disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={isBusy || !input.trim()}
            className="shrink-0 min-w-[60px] rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white shadow-sm transition-colors hover:bg-zinc-800 disabled:opacity-40 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-100"
          >
            {isBusy ? "…" : "Send ↵"}
          </button>
        </div>
        <div className="mt-2 px-1 text-[10px] text-zinc-600 dark:text-zinc-400">
          <kbd className="rounded border border-zinc-300 px-1 font-mono dark:border-zinc-700">
            ⏎
          </kbd>{" "}
          to send ·{" "}
          <kbd className="rounded border border-zinc-300 px-1 font-mono dark:border-zinc-700">
            ⇧⏎
          </kbd>{" "}
          for newline · Highlight text in a doc to quote it
        </div>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------------------

function EmptyState({ onPick }: { onPick: (q: string) => void }) {
  const examples = [
    "How do I exchange an Instant Login code for an access token?",
    "Why isn't one of my teachers syncing from PowerSchool?",
    "What's the rate limit on the Clever API, and what happens when I hit it?",
    "How do I manually add a staff member who isn't in my SIS?",
    "What's the difference between OAuth and Instant Login for SSO apps?",
  ];
  return (
    <div className="space-y-4 pt-4">
      <div className="rounded-xl border border-zinc-200 bg-gradient-to-br from-blue-50 to-indigo-50 p-5 dark:border-zinc-800 dark:from-blue-950/30 dark:to-indigo-950/30">
        <h2 className="mb-1 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          Ask anything about Clever.
        </h2>
        <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
          I search <strong>dev.clever.com</strong> and{" "}
          <strong>support.clever.com</strong> and answer with inline citations.
          Hover a citation to preview it in the right pane. I don&apos;t guess —
          if I can&apos;t find an answer, I&apos;ll say so.
        </p>
      </div>
      <div>
        <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
          Try one of these
        </div>
        <div className="flex flex-col gap-1.5">
          {examples.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => onPick(q)}
              className="group flex items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-left text-xs text-zinc-700 shadow-sm transition-all hover:-translate-y-px hover:border-blue-300 hover:bg-blue-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-blue-800 dark:hover:bg-blue-950/40"
            >
              <span className="text-blue-500 transition-transform group-hover:translate-x-0.5">
                →
              </span>
              {q}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

type SearchDocsToolPart = {
  type: "tool-searchDocs";
  state?: string;
  input?: { query?: string; corpus?: "dev" | "support" };
  output?: { results?: { corpus?: "dev" | "support" }[] };
};

function SearchDocsToolCall({ part }: { part: SearchDocsToolPart }) {
  const query = part.input?.query;
  const corpus = part.input?.corpus;
  const results = part.output?.results;
  const isDone = part.state === "output-available";

  // Count hits per corpus to show a tiny breakdown.
  let devHits = 0;
  let supportHits = 0;
  if (results) {
    for (const r of results) {
      if (r.corpus === "dev") devHits++;
      else if (r.corpus === "support") supportHits++;
    }
  }

  return (
    <div className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-[11px] text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-400">
      <span
        className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${
          isDone ? "bg-emerald-500" : "animate-pulse bg-blue-500"
        }`}
      />
      <span className="font-medium text-zinc-700 dark:text-zinc-300">
        {isDone ? "Searched" : "Searching"}
      </span>
      {corpus && (
        <span className="rounded bg-zinc-200 px-1 font-mono text-[9px] uppercase text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
          {corpus}
        </span>
      )}
      {query && (
        <span className="min-w-0 flex-1 truncate italic opacity-80">
          &ldquo;{query}&rdquo;
        </span>
      )}
      {isDone && results && (
        <span className="shrink-0 whitespace-nowrap text-[10px] text-zinc-500">
          {devHits > 0 && (
            <span className="text-indigo-600 dark:text-indigo-400">
              {devHits} dev
            </span>
          )}
          {devHits > 0 && supportHits > 0 && <span> · </span>}
          {supportHits > 0 && (
            <span className="text-emerald-600 dark:text-emerald-400">
              {supportHits} support
            </span>
          )}
          {devHits === 0 && supportHits === 0 && <span>no hits</span>}
        </span>
      )}
    </div>
  );
}
