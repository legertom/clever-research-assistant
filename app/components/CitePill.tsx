"use client";

import { useDocStore } from "@/app/providers/DocStore";

type Props = {
  docId: number;
  chunkId: number;
  quote: string | null;
  /** Sequential footnote-style number assigned by the parent message. */
  number: number;
};

/**
 * Compact numbered citation marker rendered after a cited phrase. Acts like
 * a footnote marker: hover previews the source passage in the DocViewer
 * (scroll + flash), click pins the doc as a tab. Tinted by corpus once the
 * doc has been fetched into the store.
 */
export function CitePill({ docId, quote, number }: Props) {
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
      ? "bg-emerald-100 text-emerald-800 ring-emerald-300 hover:bg-emerald-200 focus:ring-emerald-500 dark:bg-emerald-950/70 dark:text-emerald-300 dark:ring-emerald-900 dark:hover:bg-emerald-900/70"
      : doc?.corpus === "dev"
        ? "bg-indigo-100 text-indigo-800 ring-indigo-300 hover:bg-indigo-200 focus:ring-indigo-500 dark:bg-indigo-950/70 dark:text-indigo-300 dark:ring-indigo-900 dark:hover:bg-indigo-900/70"
        : "bg-blue-100 text-blue-800 ring-blue-300 hover:bg-blue-200 focus:ring-blue-500 dark:bg-blue-950/70 dark:text-blue-300 dark:ring-blue-900 dark:hover:bg-blue-900/70";

  const tooltip = doc
    ? `${doc.corpus === "support" ? "Support" : "Dev"}: ${doc.title}`
    : `Document ${docId}`;

  return (
    <sup className="mx-[1px] inline-block leading-none">
      <button
        type="button"
        onMouseEnter={handleMouseEnter}
        onFocus={handleMouseEnter}
        onClick={handleClick}
        title={tooltip}
        className={`inline-flex h-[14px] min-w-[14px] items-center justify-center rounded-full px-[3px] text-[9px] font-semibold leading-none ring-1 ring-inset transition-colors focus:outline-none focus:ring-2 ${corpusClass}`}
      >
        {number || "?"}
      </button>
    </sup>
  );
}
