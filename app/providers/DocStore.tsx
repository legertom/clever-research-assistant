"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

export type Corpus = "dev" | "support";

export type Doc = {
  id: number;
  corpus: Corpus;
  url: string;
  title: string;
  markdown: string;
};

export type HighlightTarget = {
  docId: number;
  // The verbatim substring we want to flash. The DocViewer searches its
  // text content for this and scrolls to the match via Range API.
  quote: string | null;
  // Used as a fallback scroll target when `quote` is absent or not found
  // in the rendered DOM. section_path is a human-readable heading chain
  // like "Guides > SSO > OAuth 2.0".
  sectionPath: string | null;
  // A monotonic counter so the DocViewer re-fires the scroll+flash effect
  // even when the same target is requested twice in a row.
  nonce: number;
};

export type Selection = {
  docId: number;
  text: string;
};

type DocStoreValue = {
  docs: Map<number, Doc>;
  tabs: number[];
  activeTabId: number | null;
  highlight: HighlightTarget | null;
  selection: Selection | null;
  openDoc: (docId: number) => Promise<void>;
  focusTab: (docId: number) => void;
  closeTab: (docId: number) => void;
  flashHighlight: (
    docId: number,
    quote: string | null,
    sectionPath: string | null,
  ) => Promise<void>;
  setSelection: (sel: Selection | null) => void;
};

const Ctx = createContext<DocStoreValue | null>(null);

export function DocStoreProvider({ children }: { children: ReactNode }) {
  const [docs, setDocs] = useState<Map<number, Doc>>(() => new Map());
  const [tabs, setTabs] = useState<number[]>([]);
  const [activeTabId, setActiveTabId] = useState<number | null>(null);
  const [highlight, setHighlight] = useState<HighlightTarget | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const nonceRef = useRef(0);
  // In-flight doc fetches so hovering a pill rapidly doesn't kick off 10
  // parallel fetches of the same doc.
  const inFlight = useRef<Map<number, Promise<Doc | null>>>(new Map());

  const fetchDoc = useCallback(async (docId: number): Promise<Doc | null> => {
    const existing = inFlight.current.get(docId);
    if (existing) return existing;
    const promise = (async () => {
      const res = await fetch(`/api/doc/${docId}`);
      if (!res.ok) return null;
      return (await res.json()) as Doc;
    })();
    inFlight.current.set(docId, promise);
    try {
      const doc = await promise;
      if (doc) {
        setDocs((prev) => {
          const next = new Map(prev);
          next.set(doc.id, doc);
          return next;
        });
      }
      return doc;
    } finally {
      inFlight.current.delete(docId);
    }
  }, []);

  const openDoc = useCallback(
    async (docId: number) => {
      if (!docs.has(docId)) {
        const doc = await fetchDoc(docId);
        if (!doc) return;
      }
      setTabs((prev) => (prev.includes(docId) ? prev : [...prev, docId]));
      setActiveTabId(docId);
    },
    [docs, fetchDoc],
  );

  const focusTab = useCallback((docId: number) => {
    setActiveTabId(docId);
  }, []);

  const closeTab = useCallback(
    (docId: number) => {
      setTabs((prev) => {
        const next = prev.filter((id) => id !== docId);
        if (activeTabId === docId) {
          setActiveTabId(next.length > 0 ? next[next.length - 1] : null);
        }
        return next;
      });
    },
    [activeTabId],
  );

  const flashHighlight = useCallback(
    async (
      docId: number,
      quote: string | null,
      sectionPath: string | null,
    ) => {
      // Make sure the doc is open and active.
      if (!docs.has(docId)) {
        const doc = await fetchDoc(docId);
        if (!doc) return;
      }
      setTabs((prev) => (prev.includes(docId) ? prev : [...prev, docId]));
      setActiveTabId(docId);
      nonceRef.current += 1;
      setHighlight({ docId, quote, sectionPath, nonce: nonceRef.current });
    },
    [docs, fetchDoc],
  );

  const value = useMemo<DocStoreValue>(
    () => ({
      docs,
      tabs,
      activeTabId,
      highlight,
      selection,
      openDoc,
      focusTab,
      closeTab,
      flashHighlight,
      setSelection,
    }),
    [
      docs,
      tabs,
      activeTabId,
      highlight,
      selection,
      openDoc,
      focusTab,
      closeTab,
      flashHighlight,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useDocStore() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useDocStore must be used inside <DocStoreProvider>");
  return ctx;
}
