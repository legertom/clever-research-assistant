import { sql } from "@/db/client";
import type { Corpus } from "@/lib/searchDocs";

export const maxDuration = 10;

type Params = Promise<{ id: string }>;

export async function GET(_req: Request, { params }: { params: Params }) {
  const { id } = await params;
  const docId = Number(id);
  if (!Number.isInteger(docId) || docId <= 0) {
    return Response.json({ error: "invalid id" }, { status: 400 });
  }

  const rows = await sql<
    {
      id: number;
      corpus: Corpus;
      url: string;
      title: string;
      markdown: string;
    }[]
  >`
    SELECT id, corpus, url, title, markdown
    FROM documents
    WHERE id = ${docId}
    LIMIT 1
  `;

  if (rows.length === 0) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  const doc = rows[0];
  return Response.json({
    id: Number(doc.id),
    corpus: doc.corpus,
    url: doc.url,
    title: doc.title,
    markdown: doc.markdown,
  });
}
