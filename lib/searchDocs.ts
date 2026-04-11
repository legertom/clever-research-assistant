import { embed } from "ai";
import { sql } from "@/db/client";

const EMBED_MODEL = "openai/text-embedding-3-small";
const SNIPPET_LEN = 500;

export type Corpus = "dev" | "support";

export type SearchResult = {
  document_id: number;
  chunk_id: number;
  corpus: Corpus;
  section_path: string | null;
  snippet: string;
  url: string;
  title: string;
  score: number;
};

export type SearchOptions = {
  /** Top-k results to return. */
  k?: number;
  /**
   * Restrict to a specific corpus. Defaults to searching both.
   * - "dev"     → dev.clever.com (developer docs)
   * - "support" → support.clever.com (admin & end-user help center)
   */
  corpus?: Corpus;
};

/**
 * Semantic search over ingested Clever docs (dev + support corpora).
 *
 * Embeds the query via AI Gateway, then runs a pgvector cosine-similarity
 * scan over `chunks` with an HNSW index. Returns top-k chunks with a
 * truncated snippet, a similarity score in [0..1], and the source corpus
 * so the assistant can reason about whether support or developer docs
 * are the right surface area for the question.
 */
export async function searchDocs(
  query: string,
  options: SearchOptions = {},
): Promise<SearchResult[]> {
  const k = options.k ?? 6;
  const { embedding } = await embed({
    model: EMBED_MODEL,
    value: query,
  });

  const vecLiteral = `[${embedding.join(",")}]`;

  // We branch on corpus filtering because postgres.js tagged templates don't
  // compose cleanly with optional WHERE clauses. Two code paths is simpler
  // than a dynamic query builder for two states.
  const rows = options.corpus
    ? await sql<Row[]>`
        SELECT
          c.document_id,
          c.id           AS chunk_id,
          d.corpus,
          c.section_path,
          c.content,
          d.url,
          d.title,
          (c.embedding <=> ${vecLiteral}::vector) AS distance
        FROM chunks c
        JOIN documents d ON d.id = c.document_id
        WHERE d.corpus = ${options.corpus}
        ORDER BY c.embedding <=> ${vecLiteral}::vector
        LIMIT ${k}
      `
    : await sql<Row[]>`
        SELECT
          c.document_id,
          c.id           AS chunk_id,
          d.corpus,
          c.section_path,
          c.content,
          d.url,
          d.title,
          (c.embedding <=> ${vecLiteral}::vector) AS distance
        FROM chunks c
        JOIN documents d ON d.id = c.document_id
        ORDER BY c.embedding <=> ${vecLiteral}::vector
        LIMIT ${k}
      `;

  return rows.map((r) => ({
    document_id: Number(r.document_id),
    chunk_id: Number(r.chunk_id),
    corpus: r.corpus,
    section_path: r.section_path,
    snippet:
      r.content.length > SNIPPET_LEN
        ? `${r.content.slice(0, SNIPPET_LEN)}…`
        : r.content,
    url: r.url,
    title: r.title,
    // Convert cosine distance [0..2] → similarity score [0..1]
    score: 1 - Number(r.distance),
  }));
}

type Row = {
  document_id: number;
  chunk_id: number;
  corpus: Corpus;
  section_path: string | null;
  content: string;
  url: string;
  title: string;
  distance: number;
};
