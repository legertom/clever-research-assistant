import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import postgres from "postgres";

const connectionString = process.env.DATABASE_URL_UNPOOLED;
if (!connectionString) {
  console.error("DATABASE_URL_UNPOOLED is not set. Run with --env-file=.env.local");
  process.exit(1);
}

const here = dirname(fileURLToPath(import.meta.url));
const schemaPath = join(here, "..", "db", "schema.sql");
const sql = await readFile(schemaPath, "utf8");

const client = postgres(connectionString, { ssl: "require", max: 1 });

try {
  await client.unsafe(sql);
  const tables = await client`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name IN ('documents', 'chunks')
    ORDER BY table_name
  `;
  const exts = await client`SELECT extname FROM pg_extension WHERE extname = 'vector'`;
  console.log("Tables:", tables.map((t) => t.table_name).join(", ") || "(none)");
  console.log("Extensions:", exts.map((e) => e.extname).join(", ") || "(none)");
  console.log("Migration OK");
} catch (err) {
  console.error("Migration failed:", err);
  process.exit(1);
} finally {
  await client.end();
}
