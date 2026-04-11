// Unified ingest pipeline for both Clever doc corpora.
//
// Usage:
//   node --env-file=.env.local scripts/ingest.mjs            # both corpora
//   node --env-file=.env.local scripts/ingest.mjs dev        # dev.clever.com
//   node --env-file=.env.local scripts/ingest.mjs support    # support.clever.com
//   node --env-file=.env.local scripts/ingest.mjs dev --limit 5   # first 5 (smoke test)
//
// Each source plugs in a sitemap and a per-page extractor. The rest of the
// pipeline (chunking, embedding, upserting) is shared.

import { createHash } from "node:crypto";
import { embedMany } from "ai";
import * as cheerio from "cheerio";
import postgres from "postgres";
import TurndownService from "turndown";

const RATE_MS = 500;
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
turndown.remove(["script", "style", "nav", "footer", "iframe", "noscript"]);

// ---------------------------------------------------------------------------
// Source plugins
// ---------------------------------------------------------------------------

/** @type {Record<string, import('./types').Source>} */
const SOURCES = {
  dev: {
    corpus: "dev",
    label: "dev.clever.com",
    sitemap: "https://dev.clever.com/sitemap.xml",
    filter: (u) => u.includes("/docs/") || u.includes("/reference/"),
    fetchDoc: fetchDevDoc,
  },
  support: {
    corpus: "support",
    label: "support.clever.com",
    // The support site has a sitemap index; this one lists article URLs.
    sitemap: "https://support.clever.com/s/sitemap-topicarticle-1.xml",
    filter: (u) => /\/s\/articles\/\d+/.test(u),
    fetchDoc: fetchSupportDoc,
  },
};

async function fetchSitemap(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Sitemap ${res.status}`);
  const xml = await res.text();
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  return [...new Set(urls)];
}

async function fetchDevDoc(url) {
  const res = await fetch(url, {
    headers: { "user-agent": "clever-research-assistant/0.1 (learning project)" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = await res.text();
  const $ = cheerio.load(html);
  const contentEl = $("section.content-body").first();
  if (contentEl.length === 0) return null;
  contentEl.find(".content-toc, .WhatsNext, .hub-sidebar").remove();
  const rawHtml = contentEl.html() ?? "";
  const h1 = contentEl.find("h1").first().text().trim();
  const titleTag = $("title").text().replace(/\s*\|.*$/, "").trim();
  const h1Usable = h1 && !/^table of contents$/i.test(h1);
  const title = h1Usable ? h1 : titleTag || h1 || url;
  const markdown = turndown
    .turndown(rawHtml)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { title, markdown };
}

async function fetchSupportDoc(url) {
  const res = await fetch(url, {
    headers: {
      // Salesforce Experience Cloud serves prerendered HTML to bots.
      "user-agent":
        "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = await res.text();
  const $ = cheerio.load(html);

  // Title comes from the first <title> tag (page title). The article h1 is
  // empty in the prerender, but `.article-head` holds the text version.
  const titleTag = $("title").first().text().trim();
  const articleHead = $(".article-head").first().text().trim();
  const title = articleHead || titleTag || url;

  // Article body — Salesforce Knowledge rich-text field.
  const bodyEl = $(".slds-rich-text-editor__output.forceOutputRichText").first();
  if (bodyEl.length === 0) return null;

  // Strip anchor-only TOC paragraphs that just link to local headers; they
  // add noise to embeddings without carrying semantic content.
  bodyEl.find("a[data-aura-rendered-by]").each((_, el) => {
    const href = $(el).attr("href") || "";
    if (href.startsWith("#header")) $(el).replaceWith($(el).text());
  });

  const summary = $(".article-summary").first().text().trim();
  const rawHtml = bodyEl.html() ?? "";
  let markdown = turndown
    .turndown(rawHtml)
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  // Prepend summary if present — gives the chunker a nice preface.
  if (summary && !markdown.toLowerCase().startsWith(summary.toLowerCase().slice(0, 30))) {
    markdown = `${summary}\n\n${markdown}`;
  }

  // Prepend an h1 so chunkByHeading has a natural top-level section.
  markdown = `# ${title}\n\n${markdown}`;

  return { title, markdown };
}

// ---------------------------------------------------------------------------
// Shared: chunking
// ---------------------------------------------------------------------------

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

  const out = [];
  for (const c of raw) {
    if (c.content.length <= MAX_CHUNK) {
      if (c.content.length >= MIN_CHUNK) out.push(c);
      continue;
    }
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
      const pLen = p.length + 2;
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

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function processSource(source, limit) {
  console.log(`\n=== ${source.label} (corpus=${source.corpus}) ===`);
  const all = await fetchSitemap(source.sitemap);
  let urls = all.filter(source.filter);
  console.log(`Sitemap URLs: ${all.length}, matched: ${urls.length}`);
  if (limit && limit > 0) {
    urls = urls.slice(0, limit);
    console.log(`Limited to first ${urls.length}`);
  }

  const docs = [];
  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    const tag = `[${source.corpus} ${i + 1}/${urls.length}]`;
    try {
      const result = await source.fetchDoc(url);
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
          console.log(`${tag} OK ${chunks.length}ch ${title.slice(0, 70)}`);
        }
      }
    } catch (err) {
      console.log(`${tag} FAIL ${url}: ${err.message}`);
    }
    if (i + 1 < urls.length) await new Promise((r) => setTimeout(r, RATE_MS));
  }

  const totalChunks = docs.reduce((n, d) => n + d.chunks.length, 0);
  console.log(`Fetched ${docs.length}/${urls.length} docs, ${totalChunks} chunks`);
  if (docs.length === 0) return { inserted: 0, updated: 0 };

  // Flatten + embed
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

  // Upsert
  let inserted = 0;
  let updated = 0;
  for (const doc of docs) {
    const existing = await sql`
      SELECT id FROM documents WHERE url = ${doc.url}
    `;
    let docId;
    if (existing.length === 0) {
      const row = await sql`
        INSERT INTO documents (corpus, url, title, markdown, content_hash)
        VALUES (${source.corpus}, ${doc.url}, ${doc.title}, ${doc.markdown}, ${doc.content_hash})
        RETURNING id
      `;
      docId = row[0].id;
      inserted++;
    } else {
      docId = existing[0].id;
      await sql`
        UPDATE documents
        SET corpus = ${source.corpus},
            title = ${doc.title},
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
  console.log(`${source.label}: inserted ${inserted}, updated ${updated}`);
  return { inserted, updated };
}

async function main() {
  const args = process.argv.slice(2);
  const limitIdx = args.indexOf("--limit");
  const limit = limitIdx >= 0 ? Number(args[limitIdx + 1]) : 0;
  const positional = args.filter((a, i) => {
    if (a === "--limit" || args[i - 1] === "--limit") return false;
    return !a.startsWith("--");
  });

  const targets =
    positional.length === 0
      ? Object.values(SOURCES)
      : positional.map((k) => {
          const s = SOURCES[k];
          if (!s) {
            console.error(`Unknown source "${k}". Choices: ${Object.keys(SOURCES).join(", ")}`);
            process.exit(2);
          }
          return s;
        });

  const t0 = Date.now();
  let totalInserted = 0;
  let totalUpdated = 0;
  for (const src of targets) {
    const { inserted, updated } = await processSource(src, limit);
    totalInserted += inserted;
    totalUpdated += updated;
  }

  const [{ count: docCount }] = await sql`SELECT COUNT(*)::int AS count FROM documents`;
  const [{ count: chunkCount }] = await sql`SELECT COUNT(*)::int AS count FROM chunks`;
  const byCorpus = await sql`SELECT corpus, COUNT(*)::int AS c FROM documents GROUP BY corpus ORDER BY corpus`;
  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`\nDone in ${elapsed}s`);
  console.log(`Inserted: ${totalInserted}, Updated: ${totalUpdated}`);
  console.log(`Total documents: ${docCount}, total chunks: ${chunkCount}`);
  console.log(`By corpus: ${byCorpus.map((r) => `${r.corpus}=${r.c}`).join(", ")}`);
  await sql.end();
}

main().catch(async (err) => {
  console.error("Fatal:", err);
  try {
    await sql.end();
  } catch {}
  process.exit(1);
});
