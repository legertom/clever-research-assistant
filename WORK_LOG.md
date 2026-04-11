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

### Phase C — Split-pane UI (SPEC 12-14) — IN PROGRESS

