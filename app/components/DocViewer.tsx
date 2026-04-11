"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import type { Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { useDocStore, type Doc, type Corpus } from "@/app/providers/DocStore";
import { CorpusBadge } from "./CorpusBadge";

export function DocViewer() {
  const { docs, tabs, activeTabId, focusTab, closeTab, highlight, setSelection } =
    useDocStore();
  const contentRef = useRef<HTMLDivElement | null>(null);

  const activeDoc: Doc | null =
    activeTabId !== null ? docs.get(activeTabId) ?? null : null;

  // Extract h1/h2/h3 from the active doc's markdown for the outline rail.
  // Memo so we don't rewalk on every scroll tick.
  const outline = useMemo(
    () => (activeDoc ? buildOutline(activeDoc.markdown) : []),
    [activeDoc],
  );

  // Build a markdown components override that rewrites relative image URLs
  // against the origin corpus host. We don't store images — they load
  // cross-origin from support.clever.com / dev.clever.com directly.
  const markdownComponents = useMemo<Components>(
    () => buildMarkdownComponents(activeDoc?.corpus ?? "dev", activeDoc?.url),
    [activeDoc?.corpus, activeDoc?.url],
  );

  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);

  // Highlight flash effect on citation hover/click.
  useEffect(() => {
    if (!highlight || !contentRef.current || !activeDoc) return;
    if (highlight.docId !== activeDoc.id) return;

    const container = contentRef.current;
    if (!highlight.quote) {
      container.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    const range = findTextRange(container, highlight.quote);
    if (!range) return;

    const firstRect = range.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    const offset =
      container.scrollTop + firstRect.top - containerRect.top - 120;
    container.scrollTo({ top: Math.max(0, offset), behavior: "smooth" });

    let mark: HTMLElement | null = null;
    try {
      mark = document.createElement("mark");
      mark.className = "flash-highlight";
      range.surroundContents(mark);
    } catch {
      mark = null;
    }

    const timer = setTimeout(() => {
      if (mark && mark.parentNode) {
        const parent = mark.parentNode;
        while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
        parent.removeChild(mark);
        parent.normalize();
      }
    }, 1800);

    return () => {
      clearTimeout(timer);
      if (mark && mark.parentNode) {
        const parent = mark.parentNode;
        while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
        parent.removeChild(mark);
        parent.normalize();
      }
    };
  }, [highlight, activeDoc]);

  // Select-to-ask: push highlighted text into the DocStore so Chat picks it up.
  useEffect(() => {
    if (!activeDoc) return;
    const container = contentRef.current;
    if (!container) return;

    const onMouseUp = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      if (!container.contains(range.commonAncestorContainer)) return;
      const text = sel.toString().trim();
      if (text.length < 4) return;
      setSelection({ docId: activeDoc.id, text });
    };

    container.addEventListener("mouseup", onMouseUp);
    return () => container.removeEventListener("mouseup", onMouseUp);
  }, [activeDoc, setSelection]);

  // Outline active-section tracking via IntersectionObserver.
  useEffect(() => {
    if (!activeDoc || outline.length === 0) return;
    const container = contentRef.current;
    if (!container) return;

    const headings: HTMLElement[] = Array.from(
      container.querySelectorAll("h1, h2, h3"),
    );
    if (headings.length === 0) return;

    // Assign stable ids from the outline. We match by textContent because
    // react-markdown's default id generator isn't configured.
    const textToId = new Map<string, string>();
    for (const item of outline) textToId.set(item.text, item.id);
    for (const h of headings) {
      const text = (h.textContent ?? "").trim();
      const id = textToId.get(text);
      if (id) h.id = id;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        // Pick the topmost heading currently intersecting the top 40% of
        // the viewport. If none, keep the previous active.
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActiveHeadingId(visible[0].target.id || null);
      },
      {
        root: container,
        rootMargin: "0px 0px -60% 0px",
        threshold: 0,
      },
    );
    for (const h of headings) observer.observe(h);
    // Initialize to first heading if nothing active yet.
    if (!activeHeadingId && outline[0]) setActiveHeadingId(outline[0].id);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDoc, outline]);

  if (tabs.length === 0 || !activeDoc) {
    return <EmptyState />;
  }

  return (
    <div className="flex h-full flex-col">
      {/* Tab bar */}
      <div className="flex shrink-0 items-end gap-1 overflow-x-auto border-b border-zinc-200 bg-zinc-50 px-2 pt-2 dark:border-zinc-800 dark:bg-zinc-950">
        {tabs.map((id) => {
          const doc = docs.get(id);
          if (!doc) return null;
          const active = id === activeTabId;
          return (
            <div
              key={id}
              className={`group flex shrink-0 items-center gap-2 rounded-t-md border-x border-t px-3 py-1.5 text-xs transition-colors ${
                active
                  ? "border-zinc-200 bg-white text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                  : "border-transparent text-zinc-500 hover:text-zinc-700 dark:text-zinc-500 dark:hover:text-zinc-300"
              }`}
            >
              <CorpusBadge corpus={doc.corpus} size="xs" />
              <button
                type="button"
                onClick={() => focusTab(id)}
                className="max-w-[220px] truncate text-left"
                title={doc.title}
              >
                {doc.title}
              </button>
              <button
                type="button"
                onClick={() => closeTab(id)}
                className="-mr-1 rounded px-1 text-zinc-400 opacity-0 transition-opacity hover:bg-zinc-200 hover:text-zinc-700 group-hover:opacity-100 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                aria-label={`Close ${doc.title}`}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>

      {/* Doc header */}
      <div className="flex shrink-0 items-start justify-between gap-4 border-b border-zinc-200 px-6 py-4 dark:border-zinc-800">
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center gap-2">
            <CorpusBadge corpus={activeDoc.corpus} />
            <span className="truncate text-[11px] text-zinc-500 dark:text-zinc-500">
              {corpusHost(activeDoc.corpus)}
            </span>
          </div>
          <h1 className="truncate text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            {activeDoc.title}
          </h1>
        </div>
        <a
          href={activeDoc.url}
          target="_blank"
          rel="noreferrer"
          className="shrink-0 rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 shadow-sm transition-colors hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-zinc-600 dark:hover:bg-zinc-800"
        >
          Open on Clever ↗
        </a>
      </div>

      {/* Body + outline rail */}
      <div className="relative flex min-h-0 flex-1">
        <div
          ref={contentRef}
          className="prose prose-sm dark:prose-invert min-w-0 flex-1 max-w-none overflow-y-auto px-6 py-6"
        >
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={markdownComponents}
          >
            {activeDoc.markdown}
          </ReactMarkdown>
        </div>
        {outline.length > 2 && (
          <aside className="hidden w-56 shrink-0 overflow-y-auto border-l border-zinc-200 px-4 py-6 text-xs dark:border-zinc-800 lg:block">
            <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
              On this page
            </div>
            <ul className="space-y-1">
              {outline.map((item) => {
                const isActive = activeHeadingId === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        const container = contentRef.current;
                        if (!container) return;
                        const el = container.querySelector<HTMLElement>(
                          `#${CSS.escape(item.id)}`,
                        );
                        if (!el) return;
                        const r = el.getBoundingClientRect();
                        const cr = container.getBoundingClientRect();
                        container.scrollTo({
                          top: container.scrollTop + r.top - cr.top - 24,
                          behavior: "smooth",
                        });
                      }}
                      className={`block w-full truncate text-left transition-colors ${
                        item.level === 3 ? "pl-3" : ""
                      } ${
                        isActive
                          ? "font-medium text-blue-700 dark:text-blue-400"
                          : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-500 dark:hover:text-zinc-200"
                      }`}
                    >
                      {item.text}
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function corpusHost(corpus: Corpus) {
  return corpus === "dev" ? "dev.clever.com" : "support.clever.com";
}

function corpusBaseUrl(corpus: Corpus): string {
  return corpus === "dev"
    ? "https://dev.clever.com/"
    : "https://support.clever.com/";
}

/**
 * Returns a react-markdown `components` override map that rewrites relative
 * image URLs against the originating corpus host (or the doc's own URL when
 * available, so protocol-relative and path-relative refs resolve correctly).
 * Also hardens links to open in a new tab and resolves relative link hrefs
 * the same way.
 */
function buildMarkdownComponents(
  corpus: Corpus,
  docUrl: string | undefined,
): Components {
  const base = docUrl && /^https?:\/\//.test(docUrl) ? docUrl : corpusBaseUrl(corpus);
  const resolve = (src: string | undefined): string | undefined => {
    if (!src) return src;
    try {
      return new URL(src, base).toString();
    } catch {
      return src;
    }
  };

  return {
    img({ src, alt, ...rest }) {
      const resolved = resolve(typeof src === "string" ? src : undefined);
      return (
        // We render raw <img> on purpose: doc images come from arbitrary
        // cross-origin Clever hosts (support.clever.com / dev.clever.com)
        // and we don't want to proxy them through the Next image optimizer.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          {...rest}
          src={resolved}
          alt={alt ?? ""}
          loading="lazy"
          className="rounded-md border border-zinc-200 dark:border-zinc-800"
        />
      );
    },
    a({ href, children, ...rest }) {
      const resolved = resolve(typeof href === "string" ? href : undefined);
      return (
        <a {...rest} href={resolved} target="_blank" rel="noreferrer">
          {children}
        </a>
      );
    },
  };
}

type OutlineItem = { id: string; text: string; level: 1 | 2 | 3 };

function buildOutline(markdown: string): OutlineItem[] {
  const out: OutlineItem[] = [];
  const seen = new Map<string, number>();
  const re = /^(#{1,3})\s+(.+?)\s*$/gm;
  for (const m of markdown.matchAll(re)) {
    const level = m[1].length as 1 | 2 | 3;
    // Strip inline markdown (links, code ticks, bold) for the display label.
    const text = m[2]
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/[*_`]/g, "")
      .trim();
    if (!text) continue;
    let id = slugify(text);
    const count = seen.get(id) ?? 0;
    seen.set(id, count + 1);
    if (count > 0) id = `${id}-${count}`;
    out.push({ id, text, level });
  }
  return out;
}

function slugify(s: string): string {
  return (
    "h-" +
    s
      .toLowerCase()
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .slice(0, 60)
  );
}

function EmptyState() {
  return (
    <div className="flex h-full items-center justify-center p-8 text-center">
      <div className="max-w-sm">
        <div className="mx-auto mb-4 inline-flex h-12 w-12 items-center justify-center rounded-xl bg-zinc-100 text-zinc-400 dark:bg-zinc-800 dark:text-zinc-500">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            className="h-6 w-6"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z"
            />
          </svg>
        </div>
        <h2 className="mb-1 text-sm font-semibold text-zinc-700 dark:text-zinc-200">
          No document open
        </h2>
        <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
          Ask the assistant a question. When it cites a source, hover the
          citation to preview the passage here, or click to pin the doc as a
          tab.
        </p>
      </div>
    </div>
  );
}

/**
 * Find a text Range inside `container` whose textContent matches `needle`
 * (case-insensitive). Walks text nodes sequentially, concatenating their
 * text to find the first match, then reconstructs a Range across the
 * original text nodes at that offset.
 */
function findTextRange(container: HTMLElement, needle: string): Range | null {
  const q = needle.trim();
  if (!q) return null;

  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  const offsets: number[] = [];
  let total = "";
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const t = (node as Text).textContent ?? "";
    offsets.push(total.length);
    nodes.push(node as Text);
    total += t;
  }
  if (nodes.length === 0) return null;

  const haystack = total.toLowerCase();
  const idx = haystack.indexOf(q.toLowerCase());
  if (idx === -1) return null;
  const end = idx + q.length;

  let startNodeIdx = -1;
  let startOffset = 0;
  for (let i = 0; i < nodes.length; i++) {
    const nodeStart = offsets[i];
    const nodeEnd = nodeStart + (nodes[i].textContent ?? "").length;
    if (idx >= nodeStart && idx < nodeEnd) {
      startNodeIdx = i;
      startOffset = idx - nodeStart;
      break;
    }
  }
  if (startNodeIdx === -1) return null;

  let endNodeIdx = -1;
  let endOffset = 0;
  for (let i = startNodeIdx; i < nodes.length; i++) {
    const nodeStart = offsets[i];
    const nodeEnd = nodeStart + (nodes[i].textContent ?? "").length;
    if (end > nodeStart && end <= nodeEnd) {
      endNodeIdx = i;
      endOffset = end - nodeStart;
      break;
    }
  }
  if (endNodeIdx === -1) return null;

  const range = document.createRange();
  range.setStart(nodes[startNodeIdx], startOffset);
  range.setEnd(nodes[endNodeIdx], endOffset);
  return range;
}
