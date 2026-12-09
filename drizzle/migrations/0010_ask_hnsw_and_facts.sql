-- /ask retrieval and deterministic GitHub facts.
--
-- The embedding dimension stays 768 (Qwen3-Embedding via Ollama). This
-- migration replaces the dimension-specific IVFFlat index with HNSW, adds the
-- metadata columns needed for scoping/citations, and creates the normalized
-- facts tables used for exact counts and lists.

-- ---------------------------------------------------------------------------
-- Search chunk metadata
-- ---------------------------------------------------------------------------
ALTER TABLE "search_chunks" ADD COLUMN IF NOT EXISTS "channel_name" varchar(255);
ALTER TABLE "search_chunks" ADD COLUMN IF NOT EXISTS "author_name" varchar(255);
ALTER TABLE "search_chunks" ADD COLUMN IF NOT EXISTS "repository_full_name" varchar(255);

CREATE INDEX IF NOT EXISTS "search_chunks_repository_full_name_idx"
  ON "search_chunks" USING btree ("repository_full_name");

-- IVFFlat was built without explicit lists and gave poor recall at the default
-- probes=1. HNSW is the long-term index for this corpus.
DROP INDEX IF EXISTS "search_chunks_embedding_idx";
CREATE INDEX IF NOT EXISTS "search_chunks_embedding_hnsw_idx"
  ON "search_chunks" USING hnsw ("embedding" vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

-- ---------------------------------------------------------------------------
-- Normalized GitHub facts
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "pull_requests" (
  "id" serial PRIMARY KEY NOT NULL,
  "github_id" bigint NOT NULL UNIQUE,
  "repository_id" integer NOT NULL REFERENCES "repositories"("id") ON DELETE CASCADE,
  "number" integer NOT NULL,
  "title" varchar(500) NOT NULL,
  "body" text,
  "state" varchar(50) NOT NULL,
  "author_login" varchar(255),
  "html_url" text NOT NULL,
  "created_at" timestamptz NOT NULL,
  "updated_at" timestamptz NOT NULL,
  "merged_at" timestamptz,
  "indexed_at" timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "pull_requests_repository_id_number_idx"
  ON "pull_requests" USING btree ("repository_id", "number");
CREATE INDEX IF NOT EXISTS "pull_requests_repository_id_state_idx"
  ON "pull_requests" USING btree ("repository_id", "state");
CREATE INDEX IF NOT EXISTS "pull_requests_repository_id_created_at_idx"
  ON "pull_requests" USING btree ("repository_id", "created_at");

CREATE TABLE IF NOT EXISTS "commits" (
  "id" serial PRIMARY KEY NOT NULL,
  "repository_id" integer NOT NULL REFERENCES "repositories"("id") ON DELETE CASCADE,
  "sha" varchar(64) NOT NULL,
  "message" text NOT NULL,
  "author_name" varchar(255),
  "committed_at" timestamptz,
  "html_url" text NOT NULL,
  "indexed_at" timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "commits_repository_id_sha_idx"
  ON "commits" USING btree ("repository_id", "sha");
CREATE INDEX IF NOT EXISTS "commits_repository_id_committed_at_idx"
  ON "commits" USING btree ("repository_id", "committed_at");

CREATE TABLE IF NOT EXISTS "contributors" (
  "id" serial PRIMARY KEY NOT NULL,
  "repository_id" integer NOT NULL REFERENCES "repositories"("id") ON DELETE CASCADE,
  "login" varchar(255) NOT NULL,
  "contributions" integer NOT NULL DEFAULT 0,
  "html_url" text,
  "indexed_at" timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "contributors_repository_id_login_idx"
  ON "contributors" USING btree ("repository_id", "login");

CREATE TABLE IF NOT EXISTS "repository_stats" (
  "id" serial PRIMARY KEY NOT NULL,
  "repository_id" integer NOT NULL UNIQUE REFERENCES "repositories"("id") ON DELETE CASCADE,
  "description" text,
  "default_branch" varchar(255),
  "languages" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "tech_stack" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "stars" integer NOT NULL DEFAULT 0,
  "forks" integer NOT NULL DEFAULT 0,
  "open_issues" integer NOT NULL DEFAULT 0,
  "total_issues" integer NOT NULL DEFAULT 0,
  "closed_issues" integer NOT NULL DEFAULT 0,
  "open_prs" integer NOT NULL DEFAULT 0,
  "total_prs" integer NOT NULL DEFAULT 0,
  "merged_prs" integer NOT NULL DEFAULT 0,
  "total_commits" integer NOT NULL DEFAULT 0,
  "contributor_count" integer NOT NULL DEFAULT 0,
  "as_of" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "issues_repository_id_state_idx"
  ON "issues" USING btree ("repository_id", "state");
CREATE INDEX IF NOT EXISTS "issues_repository_id_created_at_idx"
  ON "issues" USING btree ("repository_id", "created_at");
