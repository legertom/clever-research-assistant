import { embed } from "ai";
import { sql } from "@/db/client";

const EMBED_MODEL = "openai/text-embedding-3-small";
const SNIPPET_LEN = 500;

export type SearchResult = {
  document_id: number;
  chunk_id: number;
  section_path: string | null;
  snippet: string;
  url: string;
  title: string;
  score: number;
};

/**
 * Semantic search over ingested Clever dev docs.
 *
 * Embeds the query via AI Gateway, then runs a pgvector cosine-similarity
 * scan over `chunks` with an HNSW index, joining `documents` for url/title.
 * Returns top-k chunks with a truncated snippet (the model doesn't need full
 * chunk text — just enough to cite a verbatim substring).
 */
export async function searchDocs(query: string, k = 5): Promise<SearchResult[]> {
  const { embedding } = await embed({
    model: EMBED_MODEL,
    value: query,
  });

  const vecLiteral = `[${embedding.join(",")}]`;

  const rows = await sql<
    {
      document_id: number;
      chunk_id: number;
      section_path: string | null;
      content: string;
      url: string;
      title: string;
      distance: number;
    }[]
  >`
    SELECT
      c.document_id,
      c.id           AS chunk_id,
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
