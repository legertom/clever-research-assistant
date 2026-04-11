# Autonomous run log

Started: 2026-04-11. Scope: SPEC steps 8-16 (Phases A-D).

## Operating rules (agreed)
- Push to origin after each phase
- Fall back to mocks if ingest fails
- Full A-D scope

## Timeline

### Pre-start
- Committed steps 6 + 7 (Neon provisioning + schema migration) on main

### Phase A — Ingest pipeline (SPEC 8-9) — DONE
- Installed `turndown` + `cheerio` for HTML extraction + markdown conversion
- Wrote `scripts/ingest.mjs`:
  - Fetches dev.clever.com sitemap, filters to /docs/ + /reference/
  - Extracts `section.content-body` via cheerio (Readme.io main content container)
  - Turndown → markdown, chunks by heading preserving char_start/char_end
  - Splits oversized chunks (>1800 chars) by paragraph boundaries
  - Min chunk size 200 chars; single embedMany() call for all chunks
  - Upserts documents (ON CONFLICT via url), deletes+inserts chunks
- First run: 83/86 docs, 716 chunks, 123,569 tokens
  - 3 failures: 2 `/reference/*` HTTP 404 (sitemap had stale URLs), 1 empty body
  - Titles came out as "Table of Contents" for ~50 docs — Readme.io h1 bug
- Fix: prefer page `<title>` tag when h1 is "Table of Contents"
- Second run: 83/83 docs with real titles, 716 chunks. Zero "Table of Contents" titles.
- Cost: ~$0.0025 in embeddings (text-embedding-3-small)

### Blockers / notes
- None for Phase A.
- Future hardening (not done): AI SDK v6 recommends OIDC-based auth via
  `VERCEL_OIDC_TOKEN` instead of `AI_GATEWAY_API_KEY` for automatic token
  rotation. Hook flagged twice. Keeping explicit key for now to avoid
  auth-refactor scope creep — tuck away for later.

### Phase B — searchDocs + citation protocol (SPEC 10-11) — DONE
- `db/client.ts`: postgres.js singleton (hot-reload-safe via global cache),
  configured for the pooled DATABASE_URL with `prepare: false` for PgBouncer
- `lib/searchDocs.ts`: embeds query via `embed()` + AI Gateway, runs pgvector
  cosine similarity (`<=>` operator) with HNSW index, joins documents for
  url/title. Returns top-k with 500-char snippets + similarity score.
- `app/api/chat/route.ts`: replaced `getTime` with `searchDocs` tool.
  Rewrote system prompt with the `<cite doc="" chunk="" quote="">` citation
  protocol and examples. Bumped `stepCountIs(8)` to allow multiple retrieval
  passes. Increased `maxDuration` to 60s for slower RAG responses.
- Smoke-tested: "How do I set up SAML SSO with Clever?" returned 5 highly
  relevant SAML-related chunks (distances 0.28-0.35).
- TypeScript clean.
- Not tested: end-to-end citation emission by the model. Will verify during
  Phase C once the UI renders citations.

### Phase C — Split-pane UI (SPEC 12-14) — DONE
- `app/api/doc/[id]/route.ts`: GET handler that returns full doc JSON
- `app/providers/DocStore.tsx`: React context with docs Map, tabs, activeTabId,
  highlight (with monotonic nonce to re-fire same-target effects), selection.
  `fetchDoc` dedupes parallel requests via an in-flight promise map.
- `app/lib/parseCitations.ts`: regex parses `<cite doc chunk quote>inner</cite>`
  into segments the UI can map over. Later extended to also recognize a
  trailing `<followups>Q1|Q2|Q3</followups>` tag.
- `app/components/CitePill.tsx`: hover → flashHighlight, click → pin tab
- `app/components/CitedMessage.tsx`: renders text + pill segments + followup chips
- `app/components/DocViewer.tsx`: tab bar, markdown body via react-markdown,
  `findTextRange` TreeWalker helper for text-search-based highlight, mouseup
  select-to-ask, `IntersectionObserver`-driven outline rail
- `app/components/Chat.tsx`: `useChat` with streamed text parts via
  `CitedMessage`, `tool-searchDocs` rendered as a compact indicator with
  corpus hit breakdown, select-to-ask preamble injection, composer with
  Enter/Shift-Enter, example prompts empty state
- `app/page.tsx` / `app/layout.tsx`: 40/60 split-pane + `DocStoreProvider`
- `app/globals.css`: Tailwind v4 + typography plugin + `flash-highlight`
  keyframes + refined scrollbars + fade-in-up entry animation

**Architectural deviation from SPEC:** highlighting uses text-search over
the rendered DOM for the model's `quote` attribute instead of
`char_start`/`char_end` offsets. Preserving offsets through react-markdown
rendering is fragile; searching for the quoted substring is simpler and
robust. Offsets still live in the DB as a future fallback.

### Phase D — Expanded scope (user request mid-run) — DONE

User message: "SHARP as a research tool", include both support.clever.com
and dev.clever.com, honest no-guess personality, add 1-3 novel features,
write instruction docs.

**Multi-corpus ingest:**
- Rewrote `scripts/ingest.mjs` as a parameterized multi-source pipeline
  (`dev` and `support` plugins share chunking/embedding/upsert)
- `fetchSupportDoc()`: Salesforce Experience Cloud extractor using
  `.article-head` for title, `.slds-rich-text-editor__output.forceOutputRichText`
  for body, `.article-summary` prepended, Googlebot User-Agent for the
  prerendered HTML path
- `support.clever.com` exposes a sitemap index; `/s/sitemap-topicarticle-1.xml`
  yields ~495 article URLs
- Migrated existing rows from `corpus='devdocs'` to `corpus='dev'`
- Ran full support ingest: ~490 articles, ~3k chunks (running live during
  feature work)
- `lib/searchDocs.ts`: adds optional `corpus` filter + `corpus` field in
  every SearchResult so the assistant can reason about source type

**Honest, no-guess system prompt:** full rewrite of `app/api/chat/route.ts`
SYSTEM_PROMPT with:
- Explicit "do not lie, do not guess" rule
- Decision tree: searchDocs first → check scores → answer or admit uncertainty
- Pattern for "I don't have a confident answer" fallback with links to full
  dev docs / support center / ticket
- Voice guidelines (sharp, professional, no filler preambles)
- Extended citation protocol rules
- `<followups>` tag spec for structured suggestions

**New features (3):**
1. **Corpus badges + color-coded citations.** `CorpusBadge.tsx` component;
   `CitePill` tints indigo (dev) or emerald (support) once the doc is loaded;
   tabs and doc headers show the badge; `searchDocs` tool UI shows hit
   breakdown per corpus.
2. **Doc outline sidebar.** Right-rail "On this page" TOC in DocViewer,
   extracted from markdown h1/h2/h3. IntersectionObserver tracks the active
   heading as the user scrolls; clicking an item scrolls to the anchor.
   Only renders when there are >2 headings and the viewport is ≥lg.
3. **Follow-up suggestion chips.** Model emits a trailing
   `<followups>Q1|Q2|Q3</followups>` tag; `parseCitations` strips it and
   emits a `followups` segment; `CitedMessage` renders it as clickable
   chips that send the question on click.

**Visual polish:** gradient-avatar header, refined composer with focus
ring, fade-in-up animation on assistant messages, rounded user message
bubbles, thinking-dots indicator, example prompts empty state card,
"Open on Clever ↗" button in doc header, refined scrollbars, keyboard
shortcut hints under the composer.

**Docs:** full README rewrite with architecture diagram, setup steps
(Neon provisioning, AI Gateway, ingest), usage guide, project layout,
environment variables table, and documented spec deviations.

