# Clever Research Assistant

A sharp, citation-first research tool for Clever's public documentation. Ask a
question in plain English; get an answer grounded in **dev.clever.com** and
**support.clever.com**, with every factual claim hyperlinked back to the exact
passage it came from.

<p align="center">
  <em>RAG over two Clever corpora · inline citations that hover-preview ·
  "I don't know" when it doesn't know.</em>
</p>

## What makes it different

Most RAG chatbots trickle out paragraphs and hope you trust them. This one is
built for researchers who want to **verify before they act**:

- **Split pane UI.** Chat lives on the left. Every citation opens the exact
  source document on the right, with the quoted passage flash-highlighted.
- **Hover-to-preview.** Hovering a citation pill scrolls the doc pane to the
  quote without committing a tab. Clicking pins it.
- **Select-to-ask.** Highlight text in any open doc, and it drops into the
  chat composer as a quoted preamble for your next question.
- **Corpus-aware.** Every citation and tab is color-coded as `DEV` (developer
  docs) or `SUPPORT` (help center), so you know which surface area answered
  you — and the assistant can scope its search to one or the other.
- **Multi-tab document viewer.** When the assistant cites multiple sources,
  each opens as its own tab. Switch between them freely.
- **Doc outline rail.** A sticky "On this page" outline tracks the active
  heading as you scroll, for fast navigation inside long articles.
- **Follow-up suggestions.** Every answer ends with two or three clickable
  "dig deeper" chips — the model proposes the next questions worth asking.
- **Honest mode.** The assistant is explicitly instructed **not to guess**.
  If retrieval scores are weak or the snippets don't actually answer the
  question, it says so and points you to a human fallback. You'll never get
  a confidently hallucinated API endpoint.

## How it works

```
┌────────────┐     ┌──────────────┐      ┌───────────────┐
│  ingest    │     │  Neon +      │      │  /api/chat    │
│  (once)    │────▶│  pgvector    │◀────▶│  streamText + │
│            │     │  HNSW index  │      │  searchDocs   │
└────────────┘     └──────────────┘      └───────┬───────┘
       ▲                                         │
       │                                         │ UI stream
       │                                         ▼
┌──────┴───────┐                        ┌────────────────────┐
│ dev.clever   │                        │  Split-pane React  │
│ support.     │                        │  Chat + DocViewer  │
│ clever.com   │                        │  w/ inline cites   │
└──────────────┘                        └────────────────────┘
```

1. **Ingest** (`scripts/ingest.mjs`): fetches both sitemaps, extracts article
   bodies with `cheerio` (`section.content-body` for Readme.io,
   `.slds-rich-text-editor__output` for Salesforce Help Center), converts to
   markdown, chunks by heading with paragraph-boundary fallback for oversized
   sections, and embeds with `openai/text-embedding-3-small` via the Vercel
   AI Gateway. Chunks + documents land in a Neon Postgres database with the
   `vector` extension and an HNSW cosine-similarity index.
2. **Search** (`lib/searchDocs.ts`): at query time the same embedding model
   encodes the user's question, pgvector returns top-k nearest chunks, and
   the route joins `documents` to attach `url`, `title`, and `corpus`.
3. **Chat** (`app/api/chat/route.ts`): `streamText` with Claude Sonnet 4.5,
   one tool (`searchDocs`), a system prompt that enforces the citation
   protocol and "don't guess" rule, and `stepCountIs(8)` so the model can
   refine its query a few times before answering.
4. **Citations** (`app/lib/parseCitations.ts`): the client parses
   `<cite doc="N" chunk="N" quote="…">…</cite>` tags out of the streamed text
   and replaces them with interactive `<CitePill>` components that talk to
   a shared `DocStore` context.

## Tech stack

- **Next.js 16** (App Router, Turbopack) with React 19
- **Vercel AI SDK v6** (`ai`, `@ai-sdk/react`) with `streamText`,
  `embedMany`, `tool()`, `useChat`
- **Vercel AI Gateway** — one key routes to OpenAI (embeddings) and
  Anthropic (chat) without separate provider accounts
- **Neon Postgres** with `pgvector` (HNSW index, cosine similarity)
- **postgres.js** client, pooled at runtime with `prepare: false` for
  PgBouncer transaction mode; unpooled for migrations
- **Tailwind CSS v4** + `@tailwindcss/typography` for the doc pane
- **react-markdown** + `remark-gfm` for rendering
- **cheerio** + **turndown** for scrape → markdown

## Setup

### Prerequisites

- Node.js 20+ (23.x works)
- A [Vercel](https://vercel.com) account (hobby tier is fine)
- [Vercel CLI](https://vercel.com/docs/cli): `npm i -g vercel`

### 1. Clone and install

```bash
git clone https://github.com/tomleger/clever-research-assistant.git
cd clever-research-assistant
npm install
```

### 2. Link the Vercel project

```bash
vercel link
```

Pick (or create) a Vercel project. This writes `.vercel/project.json`.

### 3. Provision Neon Postgres

Install the Neon Marketplace integration — this auto-creates a database and
syncs its connection strings into your local `.env.local`:

```bash
vercel integration add neon
```

When prompted, accept the Neon terms in the browser, then re-run the command
if it bounced out. After it completes you should have, among others:

- `DATABASE_URL` — pooled connection (runtime)
- `DATABASE_URL_UNPOOLED` — unpooled (migrations, `CREATE EXTENSION`)

Pull them into `.env.local` if needed:

```bash
vercel env pull .env.local
```

### 4. Create the schema

```bash
npm run db:migrate
```

This runs `db/schema.sql` against `DATABASE_URL_UNPOOLED` and creates the
`documents` + `chunks` tables, the `vector` extension, and the HNSW index.

### 5. Get an AI Gateway key

From the Vercel dashboard, create an AI Gateway key and add it to your env:

```bash
echo 'AI_GATEWAY_API_KEY=<your-key>' >> .env.local
```

(Production deployments on Vercel can use OIDC instead of a long-lived key
— see [Vercel AI Gateway docs](https://vercel.com/docs/ai-gateway).)

### 6. Ingest the docs

```bash
# Ingest both corpora (~5-7 minutes total, ~$0.01 in embedding costs):
node --env-file=.env.local scripts/ingest.mjs

# Or one at a time:
node --env-file=.env.local scripts/ingest.mjs dev
node --env-file=.env.local scripts/ingest.mjs support

# Smoke test with just 5 articles:
node --env-file=.env.local scripts/ingest.mjs support --limit 5
```

The script is **idempotent**: re-running it upserts by URL, so it's safe to
re-run after the docs are updated.

### 7. Run the app

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Using it

1. **Ask a question.** Start with something concrete — API names, flow
   names, or "how do I X" phrasings work best.
2. **Hover the citation pills** that appear in the answer. The right pane
   scrolls to the exact passage and flashes it yellow.
3. **Click a pill** to pin the doc as a tab.
4. **Select text in the doc pane** to drop it into the composer as a
   blockquote, then ask a follow-up about it.
5. **Click a suggestion chip** under the answer to send that follow-up
   question.
6. **Click "Open on Clever ↗"** in the doc header to read the original
   article on clever.com in a new tab.

## Project layout

```
app/
  api/
    chat/route.ts           # streamText + searchDocs tool
    doc/[id]/route.ts       # fetch a full document by id
  components/
    Chat.tsx                # left pane — useChat, empty state, composer
    DocViewer.tsx           # right pane — tabs, markdown, outline rail
    CitedMessage.tsx        # parses <cite>/<followups>, renders pills/chips
    CitePill.tsx            # hover-preview citation pill
    CorpusBadge.tsx         # DEV / SUPPORT color-coded badge
  lib/
    parseCitations.ts       # regex parser for <cite> and <followups> tags
  providers/
    DocStore.tsx            # React context: docs, tabs, highlight, selection
  globals.css               # Tailwind v4 + flash-highlight keyframes
  layout.tsx                # root layout, wraps in DocStoreProvider
  page.tsx                  # split-pane shell

db/
  client.ts                 # postgres.js singleton (pooled, prepare:false)
  schema.sql                # documents + chunks + HNSW index

lib/
  searchDocs.ts             # embed + pgvector query + corpus filter

scripts/
  ingest.mjs                # unified ingest for dev + support corpora
  migrate.mjs               # runs schema.sql via unpooled connection

SPEC.md                     # design spec
WORK_LOG.md                 # running build log
```

## Scripts

```bash
npm run dev          # next dev (Turbopack)
npm run build        # next build
npm run start        # next start
npm run lint         # eslint
npm run db:migrate   # apply db/schema.sql to DATABASE_URL_UNPOOLED
```

## Environment variables

| Variable                 | Used by            | Notes                                   |
| ------------------------ | ------------------ | --------------------------------------- |
| `DATABASE_URL`           | `db/client.ts`     | Pooled Neon URL (runtime queries)       |
| `DATABASE_URL_UNPOOLED`  | migrations, ingest | Unpooled — needed for `CREATE EXTENSION`|
| `AI_GATEWAY_API_KEY`     | chat, embed        | Vercel AI Gateway key                   |

All three are populated by `vercel env pull .env.local` after Neon is
installed via the Marketplace integration.

## Deviations from the spec

- **Highlight targeting.** SPEC says `char_start`/`char_end` offsets from the
  stored markdown should drive the DocViewer scroll. We instead do a
  text-search over the rendered DOM for the model's `quote` attribute,
  because preserving char offsets through `react-markdown` rendering is
  fragile. The offsets are still stored in the DB and available as a future
  fallback.
- **Multi-corpus.** The SPEC was single-corpus (dev only). The working app
  searches and displays both dev and support, with a `corpus` column on
  `documents` and optional filter in `searchDocs`.

## Known limitations

- **No auth.** Anyone who can reach the server can use the chat endpoint.
  If deploying publicly, put it behind Vercel deployment protection or add
  your own auth before turning it loose.
- **No rate limiting.** Same caveat.
- **Single-session chat.** `useChat` state is in-memory; refreshing the page
  clears the conversation. Persistence is on the roadmap.
- **No observability.** Route handlers don't log or trace yet. Wire up
  `@vercel/otel` or similar before going to production.

## License

MIT — this is a learning project built against Clever's own public docs.
