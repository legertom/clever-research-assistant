"use client";

import { useDocStore } from "@/app/providers/DocStore";

type Props = {
  docId: number;
  chunkId: number;
  quote: string | null;
  children: React.ReactNode;
};

/**
 * Inline citation pill rendered inside an assistant message. Hover previews
 * the cited passage in the DocViewer (scroll + flash), click pins the doc
 * as a tab. The pill color tints to match the source corpus once the doc
 * has been fetched into the store.
 */
export function CitePill({ docId, quote, children }: Props) {
  const { flashHighlight, openDoc, docs } = useDocStore();
  const doc = docs.get(docId);

  const handleMouseEnter = () => {
    void flashHighlight(docId, quote, null);
  };

  const handleClick = () => {
    void openDoc(docId);
  };

  // Color tint by corpus (once we know it). Defaults to blue for unknown.
  const corpusClass =
    doc?.corpus === "support"
      ? "bg-emerald-100 text-emerald-800 ring-emerald-200 hover:bg-emerald-200 focus:ring-emerald-400 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-900 dark:hover:bg-emerald-900/60"
      : doc?.corpus === "dev"
        ? "bg-indigo-100 text-indigo-800 ring-indigo-200 hover:bg-indigo-200 focus:ring-indigo-400 dark:bg-indigo-950/60 dark:text-indigo-300 dark:ring-indigo-900 dark:hover:bg-indigo-900/60"
        : "bg-blue-100 text-blue-700 ring-blue-200 hover:bg-blue-200 focus:ring-blue-400 dark:bg-blue-950/60 dark:text-blue-300 dark:ring-blue-900 dark:hover:bg-blue-900/60";

  const tooltip = doc
    ? `${doc.corpus === "support" ? "Support" : "Dev"}: ${doc.title}`
    : `Document ${docId}`;

  return (
    <button
      type="button"
      onMouseEnter={handleMouseEnter}
      onFocus={handleMouseEnter}
      onClick={handleClick}
      title={tooltip}
      className={`mx-0.5 inline-flex items-center rounded-full px-2 py-[1px] text-[0.72em] font-medium ring-1 ring-inset transition-colors focus:outline-none focus:ring-2 ${corpusClass}`}
    >
      <span className="underline decoration-dotted underline-offset-2">
        {children}
      </span>
    </button>
  );
}
