import { createHash } from "node:crypto";
import { embedMany } from "ai";
import * as cheerio from "cheerio";
import postgres from "postgres";
import TurndownService from "turndown";

const SITEMAP = "https://dev.clever.com/sitemap.xml";
const RATE_MS = 500; // ~2 req/sec — well under Cloudflare ratelimit
const MIN_CHUNK = 200;
const MAX_CHUNK = 1800;
const EMBED_MODEL = "openai/text-embedding-3-small";

const connectionString = process.env.DATABASE_URL_UNPOOLED;
if (!connectionString) {
  console.error("DATABASE_URL_UNPOOLED is not set. Run with --env-file=.env.local");
  process.exit(1);
}
if (!process.env.AI_GATEWAY_API_KEY) {
  console.error("AI_GATEWAY_API_KEY is not set.");
  process.exit(1);
}

const sql = postgres(connectionString, { ssl: "require", max: 1 });
const turndown = new TurndownService({
  headingStyle: "atx",
  codeBlockStyle: "fenced",
  bulletListMarker: "-",
});
// Strip nav/footer boilerplate and API playground junk
turndown.remove(["script", "style", "nav", "footer", "iframe", "noscript"]);

async function fetchSitemap() {
  const res = await fetch(SITEMAP);
  if (!res.ok) throw new Error(`Sitemap ${res.status}`);
  const xml = await res.text();
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  return [...new Set(urls)];
}

async function fetchDoc(url) {
  const res = await fetch(url, {
    headers: { "user-agent": "clever-research-assistant/0.1 (learning project)" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = await res.text();
  const $ = cheerio.load(html);
  // Readme.io main content container
  const contentEl = $("section.content-body").first();
  if (contentEl.length === 0) return null;
  // Drop sidebar + TOC + whats-next block inside the section
  contentEl.find(".content-toc, .WhatsNext, .hub-sidebar").remove();
  const rawHtml = contentEl.html() ?? "";
  const h1 = contentEl.find("h1").first().text().trim();
  const titleTag = $("title").text().replace(/\s*\|.*$/, "").trim();
  // Readme.io sometimes has an h1 labeled "Table of Contents" — prefer the page
  // <title> tag in that case since it carries the real doc name.
  const h1Usable = h1 && !/^table of contents$/i.test(h1);
  const title = h1Usable ? h1 : titleTag || h1 || url;
  const markdown = turndown
    .turndown(rawHtml)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { title, markdown };
}

function chunkByHeading(markdown) {
  const headings = [...markdown.matchAll(/^(#{1,6})\s+(.+)$/gm)];
  const raw = [];
  if (headings.length === 0) {
    raw.push({
      section_path: null,
      content: markdown,
      char_start: 0,
      char_end: markdown.length,
    });
  } else {
    // Preface before first heading
    if (headings[0].index > 0) {
      const preface = markdown.slice(0, headings[0].index).trim();
      if (preface.length >= MIN_CHUNK) {
        raw.push({
          section_path: null,
          content: preface,
          char_start: 0,
          char_end: headings[0].index,
        });
      }
    }
    const stack = [];
    for (let i = 0; i < headings.length; i++) {
      const h = headings[i];
      const level = h[1].length;
      const title = h[2].trim();
      const start = h.index;
      const end = i + 1 < headings.length ? headings[i + 1].index : markdown.length;
      while (stack.length >= level) stack.pop();
      stack[level - 1] = title;
      const section_path = stack.filter(Boolean).join(" > ");
      const content = markdown.slice(start, end).trim();
      raw.push({ section_path, content, char_start: start, char_end: end });
    }
  }

  // Split chunks that exceed MAX_CHUNK by paragraph boundaries
  const out = [];
  for (const c of raw) {
    if (c.content.length <= MAX_CHUNK) {
      if (c.content.length >= MIN_CHUNK) out.push(c);
      continue;
    }
    // Walk paragraphs, preserving offsets
    const paras = c.content.split(/\n\n/);
    let bufStart = c.char_start;
    let buf = "";
    let cursor = c.char_start;
    const flush = (endPos) => {
      const trimmed = buf.trim();
      if (trimmed.length >= MIN_CHUNK) {
        out.push({
          section_path: c.section_path,
          content: trimmed,
          char_start: bufStart,
          char_end: endPos,
        });
      }
    };
    for (const p of paras) {
      const pLen = p.length + 2; // include the \n\n separator
      if (buf.length + pLen > MAX_CHUNK && buf.length >= MIN_CHUNK) {
        flush(cursor);
        bufStart = cursor;
        buf = p;
      } else {
        buf = buf ? `${buf}\n\n${p}` : p;
      }
      cursor += pLen;
    }
    flush(cursor);
  }
  return out;
}

async function main() {
  const t0 = Date.now();
  console.log("Fetching sitemap...");
  const all = await fetchSitemap();
  const urls = all.filter((u) => u.includes("/docs/") || u.includes("/reference/"));
  console.log(`Sitemap URLs: ${all.length}, doc URLs: ${urls.length}`);

  const docs = [];
  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    const tag = `[${i + 1}/${urls.length}]`;
    try {
      const result = await fetchDoc(url);
      if (!result || result.markdown.length < 100) {
        console.log(`${tag} SKIP (empty) ${url}`);
      } else {
        const { title, markdown } = result;
        const content_hash = createHash("sha256").update(markdown).digest("hex");
        const chunks = chunkByHeading(markdown);
        if (chunks.length === 0) {
          console.log(`${tag} SKIP (0 chunks) ${url}`);
        } else {
          docs.push({ url, title, markdown, content_hash, chunks });
          console.log(`${tag} OK ${chunks.length}ch ${title}`);
        }
      }
    } catch (err) {
      console.log(`${tag} FAIL ${url}: ${err.message}`);
    }
    if (i + 1 < urls.length) await new Promise((r) => setTimeout(r, RATE_MS));
  }

  const totalChunks = docs.reduce((n, d) => n + d.chunks.length, 0);
  console.log(`\nFetched ${docs.length}/${urls.length} docs, ${totalChunks} chunks`);
  if (docs.length === 0) {
    console.error("No docs fetched. Aborting before embed.");
    await sql.end();
    process.exit(2);
  }

  // Flatten chunks and track index so we can map embeddings back
  const flat = [];
  for (const doc of docs) {
    for (const chunk of doc.chunks) {
      chunk._idx = flat.length;
      flat.push(chunk.content);
    }
  }

  console.log(`Embedding ${flat.length} chunks with ${EMBED_MODEL}...`);
  const { embeddings, usage } = await embedMany({
    model: EMBED_MODEL,
    values: flat,
  });
  console.log(`Embeddings OK. Tokens used: ${usage.tokens}`);

  console.log("Upserting into Neon...");
  let inserted = 0;
  let updated = 0;
  for (const doc of docs) {
    const existing = await sql`
      SELECT id, content_hash FROM documents WHERE url = ${doc.url}
    `;
    let docId;
    if (existing.length === 0) {
      const row = await sql`
        INSERT INTO documents (corpus, url, title, markdown, content_hash)
        VALUES ('devdocs', ${doc.url}, ${doc.title}, ${doc.markdown}, ${doc.content_hash})
        RETURNING id
      `;
      docId = row[0].id;
      inserted++;
    } else {
      docId = existing[0].id;
      await sql`
        UPDATE documents
        SET title = ${doc.title},
            markdown = ${doc.markdown},
            content_hash = ${doc.content_hash},
            updated_at = now()
        WHERE id = ${docId}
      `;
      await sql`DELETE FROM chunks WHERE document_id = ${docId}`;
      updated++;
    }

    for (const chunk of doc.chunks) {
      const vec = embeddings[chunk._idx];
      const vecLiteral = `[${vec.join(",")}]`;
      await sql`
        INSERT INTO chunks (document_id, section_path, content, char_start, char_end, embedding)
        VALUES (
          ${docId},
          ${chunk.section_path},
          ${chunk.content},
          ${chunk.char_start},
          ${chunk.char_end},
          ${vecLiteral}
        )
      `;
    }
  }

  const [{ count: docCount }] = await sql`SELECT COUNT(*)::int AS count FROM documents`;
  const [{ count: chunkCount }] = await sql`SELECT COUNT(*)::int AS count FROM chunks`;
  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`\nDone in ${elapsed}s`);
  console.log(`Inserted: ${inserted}, Updated: ${updated}`);
  console.log(`Total documents: ${docCount}, total chunks: ${chunkCount}`);
  await sql.end();
}

main().catch(async (err) => {
  console.error("Fatal:", err);
  try {
    await sql.end();
  } catch {}
  process.exit(1);
});
