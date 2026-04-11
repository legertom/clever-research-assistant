CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS documents (
  id            bigserial PRIMARY KEY,
  corpus        text NOT NULL,
  url           text UNIQUE NOT NULL,
  title         text NOT NULL,
  markdown      text NOT NULL,
  content_hash  text NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chunks (
  id            bigserial PRIMARY KEY,
  document_id   bigint NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  section_path  text,
  content       text NOT NULL,
  char_start    int NOT NULL,
  char_end      int NOT NULL,
  embedding     vector(1536) NOT NULL
);

CREATE INDEX IF NOT EXISTS chunks_embedding_hnsw_idx
  ON chunks USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS chunks_document_id_idx
  ON chunks (document_id);
