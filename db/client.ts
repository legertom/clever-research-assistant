import postgres from "postgres";

// Singleton across hot reloads in dev. Reuses the same connection pool so we
// don't exhaust the database during `next dev` refreshes.
const globalForPg = globalThis as unknown as {
  __sql?: ReturnType<typeof postgres>;
};

export const sql =
  globalForPg.__sql ??
  postgres(process.env.DATABASE_URL!, {
    ssl: "require",
    max: 5,
    // PgBouncer transaction pooling (Neon pooled URL) does not support prepared
    // statements across connections, so disable caching them.
    prepare: false,
  });

if (process.env.NODE_ENV !== "production") {
  globalForPg.__sql = sql;
}
