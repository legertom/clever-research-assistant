# Clever Research Assistant — spec

> **Status: Phase 1, step 7 complete.** Neon provisioned + schema migrated.
> `documents` and `chunks` tables live with `pgvector` extension and HNSW
> index. Migration runs via `npm run db:migrate`. Next up is the ingest
> script + real `searchDocs` tool + split-pane UI.

## One-line pitch

A chat-based AI that turns Clever's public docs into a navigable, AI-narrated
reading experience: docs on the right, chat on the left, inline citations
that scroll and highlight the exact text being referenced.

## Why this exists

This is a learning project for Next.js 16 + the Vercel AI SDK + AI Gateway.
It is also a genuinely useful tool for Clever employees who need to navigate
the company's own support and developer documentation.

Audience is internal to Clever. The eventual deployment target is the
Clever work Vercel team.

## The novel UX

The typical RAG chatbot makes chat the primary surface and treats sources as
footnotes. This project inverts that: the **source document is the primary
surface** and the chat is a lens that directs attention within it.

```
┌─────────────────────────────────────────────────────────────────┐
│  [Clever Research Assistant]                                    │
├───────────────────────────────┬─────────────────────────────────┤
│  DocViewer (60%)              │  Chat (40%)                     │
│                               │                                 │
│  ┌─Tabs: [Overview] [SSO]─┐   │  Assistant:                     │
│  ├─────────────────────────┤   │    Clever's SSO uses           │
│  │ # Single Sign-On        │   │    [OAuth 2.0 and SAML]•       │
│  │                         │   │    for authentication.         │
│  │ Clever supports         │   │                                │
│  │ ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓│ ← │  You:                          │
│  │ OAuth 2.0 and SAML 2.0  │   │    How does SAML work?         │
│  │ ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓│   │                                │
│  │ for SSO.                │   │  [________input_________]      │
│  └─────────────────────────┘   │                                │
└───────────────────────────────┴─────────────────────────────────┘
```

Three interactions define the experience:

1. **Bot emits an inline citation** → pill renders in the chat message.
2. **User hovers the pill** → DocViewer scrolls to the exact location in the
   source document and flashes a highlight on the referenced text.
3. **User selects text in the DocViewer** → a floating "Ask about this"
   button appears, dropping the selection into the chat input as context.

## Stack (locked)

| Layer | Choice | Version |
|---|---|---|
| Framework | Next.js (App Router, Turbopack default) | 16.2.3 |
| Language | TypeScript | 5 |
| Styling | Tailwind CSS | 4 |
| Font | Geist | (via next/font/google) |
| Chat SDK | Vercel AI SDK | `ai@6.0.157`, `@ai-sdk/react@3.0.159` |
| Chat model | `anthropic/claude-sonnet-4.5` via AI Gateway | |
| Embeddings | `openai/text-embedding-3-small` via AI Gateway | 1536 dims |
| Database | Neon Postgres (via Vercel Marketplace) | |
| Vector | `pgvector` with HNSW index | |
| Package manager | npm | |

## Corpora

| Corpus | Source | ~Count | Notes |
|---|---|---|---|
| Dev docs | `dev.clever.com/sitemap.xml` | ~90 | Readme.io, server-rendered, plain fetch works — **Phase 1 target** |
| Support | `support.clever.com/s/sitemap-topicarticle-1.xml` | ~80-120 EN | Salesforce Service Cloud, client-hydrated, needs Playwright — **Phase 2, deferred** |

## Schema

```sql
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE documents (
  id            bigserial PRIMARY KEY,
  corpus        text NOT NULL,               -- 'devdocs' | 'support'
  url           text UNIQUE NOT NULL,
  title         text NOT NULL,
  markdown      text NOT NULL,               -- full doc, rendered in right pane
  content_hash  text NOT NULL,               -- for idempotent upserts
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE chunks (
  id            bigserial PRIMARY KEY,
  document_id   bigint NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  section_path  text,                        -- "Guides > SSO > OAuth 2.0"
  content       text NOT NULL,
  char_start    int NOT NULL,                -- offset into parent markdown
  char_end      int NOT NULL,                -- offset into parent markdown
  embedding     vector(1536) NOT NULL
);

CREATE INDEX ON chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX ON chunks (document_id);
```

**Why store the full markdown** on each document row: the DocViewer renders
the entire doc, not just retrieved chunks. Chunks carry `char_start` and
`char_end` offsets pointing back into their parent's markdown, which is how
the UI knows where to scroll and highlight.

## Citation protocol

The model emits inline citations as custom tags in its streamed text:

```
Clever's Single Sign-On uses <cite doc="7" chunk="42" quote="Clever supports OAuth 2.0 and SAML 2.0">OAuth 2.0 and SAML</cite> for authentication.
```

- `doc` and `chunk` are database IDs returned by the `searchDocs` tool.
- `quote` is a verbatim substring of the chunk's content, character-for-character.
- Client-side, a remark plugin replaces each `<cite>` tag with an interactive
  `<CitePill>` component.
- On pill hover, the DocViewer scrolls to `char_start` in doc `doc` and
  flashes a highlight. If `quote` is present and `indexOf(quote)` succeeds
  within the chunk's character range, the highlight narrows to just that
  substring (sentence-level precision). Otherwise it falls back to the full
  chunk range.
- If the LLM fails to emit a well-formed tag, the raw text still renders —
  graceful degradation.

System prompt enforces the format:

```
When you make a factual claim about Clever, cite your source inline using:
<cite doc="{document_id}" chunk="{chunk_id}" quote="verbatim substring from source">text that makes the claim</cite>

Rules:
- The `quote` attribute must be a verbatim substring of the chunk content —
  character-for-character, including punctuation.
- Cite every specific claim (numbers, API names, procedures).
- If the retrieved chunks don't support a claim, don't cite — say you're
  answering from general knowledge.
```

## Build sequence

### Phase 1

- [x] 1. Scaffold Next 16 app
- [x] 2. Install AI SDK v6 + zod
- [x] 3. Route handler with `streamText` + AI Gateway
- [x] 4. `useChat` client with `message.parts[]` rendering
- [x] 5. Dummy `getTime` tool + smoke-tested end-to-end
- [x] 6. Provision Neon via Vercel Marketplace, add `DATABASE_URL` to `.env.local`
- [x] 7. Schema migration — create `documents` + `chunks` tables
- [ ] 8. `scripts/ingest.ts` — crawl dev.clever.com sitemap, fetch, convert
      HTML→markdown, chunk by heading *preserving char offsets*, embed, upsert
- [ ] 9. First ingest run — verify ~90 docs land correctly
- [ ] 10. Real `searchDocs` tool (replace `getTime`)
- [ ] 11. Citation protocol in system prompt
- [ ] 12. Split-pane UI — DocViewer (right) + Chat (left)
- [ ] 13. Highlight layer — pill hover → scroll + flash
- [ ] 14. Select-to-ask interaction
- [ ] 15. `'use cache'` on `searchDocs` with `cacheTag('rag')`
- [ ] 16. Tab bar for multi-doc view

### Phase 2 (deferred)

- Playwright-based Salesforce scraper for `support.clever.com`
- Filter to `language=en_US`
- Merge into same `documents` table with `corpus = 'support'`

## Environment variables

```bash
# .env.local (gitignored)
AI_GATEWAY_API_KEY=vck_...    # Already set and working
DATABASE_URL=postgres://...   # Added after Neon provisioning
```

## Learning goals

This project exists to learn, specifically:

- **Next.js 16**: App Router, Turbopack, Cache Components, Route Handlers,
  server vs client components, streaming
- **Vercel AI SDK v6**: `useChat`, `streamText`, tool calling, `UIMessage`
  parts, the stream protocol, `Output.object` for structured generation
- **AI Gateway**: single-key provider routing, observability, model portability
- **RAG patterns**: chunking with offset preservation, HNSW search, citation
  fidelity, custom UX beyond the chatbot default
