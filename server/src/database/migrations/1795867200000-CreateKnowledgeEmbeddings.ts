import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Independent DDL only. Never installs extensions or changes existing content. */
export class CreateKnowledgeEmbeddings1795867200000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      DO $$ BEGIN
        IF current_user <> 'jarvis_migrator' OR current_setting('server_encoding') <> 'UTF8' THEN
          RAISE EXCEPTION 'Embedding migration requires the migrator and UTF8';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_extension e
          JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
          WHERE e.extname = 'vector' AND n.nspname = 'public') THEN
          RAISE EXCEPTION 'Embedding migration requires vector in public';
        END IF;
      END $$;

      CREATE TABLE app.knowledge_embedding_generations (
        id UUID PRIMARY KEY,
        knowledge_source_id UUID NOT NULL REFERENCES app.knowledge_sources(id) ON DELETE RESTRICT,
        source_updated_at TIMESTAMPTZ NOT NULL,
        source_hash TEXT NOT NULL CHECK (source_hash ~ '^[0-9a-f]{64}$'),
        model_id TEXT NOT NULL CHECK (model_id = 'Xenova/multilingual-e5-small'),
        model_revision TEXT NOT NULL CHECK (model_revision = '761b726dd34fb83930e26aab4e9ac3899aa1fa78'),
        tokenizer_revision TEXT NOT NULL CHECK (tokenizer_revision = model_revision),
        preprocessing_version TEXT NOT NULL CHECK (preprocessing_version = 'e5-q8-prefix-mean-pooling-l2-v1'),
        dimensions INTEGER NOT NULL CHECK (dimensions = 384),
        max_input_tokens INTEGER NOT NULL CHECK (max_input_tokens = 512),
        chunking_version TEXT NOT NULL CHECK (chunking_version = 'grapheme-window-v1'),
        chunking_runtime TEXT NOT NULL CHECK (length(chunking_runtime) > 0),
        max_chunk_size INTEGER NOT NULL CHECK (max_chunk_size > 0),
        overlap INTEGER NOT NULL CHECK (overlap >= 0 AND overlap < max_chunk_size),
        expected_chunks INTEGER NOT NULL CHECK (expected_chunks > 0),
        state TEXT NOT NULL DEFAULT 'preparing' CHECK (state IN ('preparing', 'published', 'invalidated')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
        published_at TIMESTAMPTZ NULL,
        invalidated_at TIMESTAMPTZ NULL,
        CHECK ((state = 'preparing' AND published_at IS NULL AND invalidated_at IS NULL)
          OR (state = 'published' AND published_at IS NOT NULL AND invalidated_at IS NULL)
          OR (state = 'invalidated' AND invalidated_at IS NOT NULL))
      );
      CREATE INDEX idx_embedding_generations_source ON app.knowledge_embedding_generations(knowledge_source_id, state);
      CREATE UNIQUE INDEX uq_embedding_published_source ON app.knowledge_embedding_generations(knowledge_source_id)
        WHERE state = 'published';

      CREATE TABLE app.knowledge_embedding_chunks (
        generation_id UUID NOT NULL REFERENCES app.knowledge_embedding_generations(id) ON DELETE RESTRICT,
        position INTEGER NOT NULL CHECK (position >= 0),
        start_offset INTEGER NOT NULL CHECK (start_offset >= 0),
        end_offset INTEGER NOT NULL CHECK (end_offset > start_offset),
        content TEXT NOT NULL CHECK (length(btrim(content)) > 0),
        content_hash TEXT NOT NULL CHECK (content_hash ~ '^[0-9a-f]{64}$'),
        token_count INTEGER NOT NULL CHECK (token_count BETWEEN 1 AND 512),
        embedding public.vector(384) NOT NULL CHECK (abs(public.vector_norm(embedding) - 1) < 0.00001),
        PRIMARY KEY (generation_id, position)
      );

      CREATE FUNCTION app.embedding_utf16_length(TEXT) RETURNS INTEGER
      LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path = pg_catalog AS $$
        SELECT coalesce(sum(CASE WHEN octet_length(symbol) = 4 THEN 2 ELSE 1 END), 0)::integer
        FROM regexp_split_to_table($1, '') AS chars(symbol) WHERE symbol <> ''
      $$;
      CREATE FUNCTION app.embedding_utf16_slice(TEXT, INTEGER, INTEGER) RETURNS TEXT
      LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path = pg_catalog AS $$
        SELECT coalesce(string_agg(symbol, '' ORDER BY ordinal), '') FROM (
          SELECT symbol, ordinal, sum(CASE WHEN octet_length(symbol) = 4 THEN 2 ELSE 1 END)
            OVER (ORDER BY ordinal) AS end_units
          FROM regexp_split_to_table($1, '') WITH ORDINALITY AS chars(symbol, ordinal)
          WHERE symbol <> ''
        ) AS units WHERE end_units > $2 AND end_units <= $3
      $$;

      CREATE FUNCTION app.guard_embedding_generation() RETURNS trigger
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
      DECLARE source_row app.knowledge_sources%ROWTYPE; actual_count INTEGER;
      BEGIN
        IF TG_OP = 'INSERT' THEN
          IF NEW.state <> 'preparing' OR NEW.published_at IS NOT NULL OR NEW.invalidated_at IS NOT NULL THEN
            RAISE EXCEPTION 'Embedding generation must start preparing';
          END IF;
        ELSE
          IF (to_jsonb(NEW) - ARRAY['state','published_at','invalidated_at']) IS DISTINCT FROM
             (to_jsonb(OLD) - ARRAY['state','published_at','invalidated_at']) THEN
            RAISE EXCEPTION 'Embedding generation metadata is immutable';
          END IF;
          IF NEW.state = OLD.state THEN
            NEW.published_at := OLD.published_at; NEW.invalidated_at := OLD.invalidated_at;
            RETURN NEW;
          END IF;
          IF NOT ((OLD.state = 'preparing' AND NEW.state IN ('published','invalidated'))
            OR (OLD.state = 'published' AND NEW.state = 'invalidated')) THEN
            RAISE EXCEPTION 'Invalid embedding generation transition';
          END IF;
          IF NEW.state = 'invalidated' THEN
            NEW.published_at := OLD.published_at; NEW.invalidated_at := clock_timestamp();
            RETURN NEW;
          END IF;
        END IF;
        SELECT * INTO source_row FROM app.knowledge_sources WHERE id = NEW.knowledge_source_id FOR UPDATE;
        IF NOT FOUND OR source_row.deleted_at IS NOT NULL OR source_row.updated_at <> NEW.source_updated_at
          OR encode(sha256(convert_to(source_row.content, 'UTF8')), 'hex') <> NEW.source_hash THEN
          RAISE EXCEPTION 'Embedding generation source is stale';
        END IF;
        IF NEW.state = 'published' THEN
          SELECT count(*) INTO actual_count FROM app.knowledge_embedding_chunks WHERE generation_id = NEW.id;
          IF actual_count <> NEW.expected_chunks OR EXISTS (
            SELECT 1 FROM (
              SELECT position, start_offset, end_offset,
                row_number() OVER (ORDER BY position) - 1 AS ordinal,
                lag(end_offset) OVER (ORDER BY position) AS previous_end,
                lag(start_offset) OVER (ORDER BY position) AS previous_start
              FROM app.knowledge_embedding_chunks WHERE generation_id = NEW.id
            ) AS ordered_chunks WHERE position <> ordinal
              OR (position = 0 AND start_offset <> 0)
              OR (position > 0 AND (start_offset > previous_end OR start_offset <= previous_start OR end_offset <= previous_end))
          ) OR (SELECT max(end_offset) FROM app.knowledge_embedding_chunks WHERE generation_id = NEW.id)
            <> app.embedding_utf16_length(source_row.content) THEN
            RAISE EXCEPTION 'Embedding generation is incomplete';
          END IF;
          NEW.published_at := clock_timestamp(); NEW.invalidated_at := NULL;
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER trg_guard_embedding_generation BEFORE INSERT OR UPDATE ON app.knowledge_embedding_generations
        FOR EACH ROW EXECUTE FUNCTION app.guard_embedding_generation();

      CREATE FUNCTION app.guard_embedding_chunk() RETURNS trigger
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
      DECLARE generation_row app.knowledge_embedding_generations%ROWTYPE; source_row app.knowledge_sources%ROWTYPE;
      BEGIN
        SELECT s.* INTO source_row FROM app.knowledge_sources s
          JOIN app.knowledge_embedding_generations g ON g.knowledge_source_id = s.id
          WHERE g.id = NEW.generation_id FOR UPDATE OF s;
        SELECT * INTO generation_row FROM app.knowledge_embedding_generations WHERE id = NEW.generation_id FOR UPDATE;
        IF generation_row.id IS NULL OR source_row.id IS NULL OR source_row.deleted_at IS NOT NULL
          OR generation_row.state <> 'preparing' OR source_row.updated_at <> generation_row.source_updated_at
          OR encode(sha256(convert_to(source_row.content, 'UTF8')), 'hex') <> generation_row.source_hash
          OR NEW.position >= generation_row.expected_chunks
          OR NEW.end_offset - NEW.start_offset <> app.embedding_utf16_length(NEW.content)
          OR app.embedding_utf16_slice(source_row.content, NEW.start_offset, NEW.end_offset) <> NEW.content
          OR encode(sha256(convert_to(NEW.content, 'UTF8')), 'hex') <> NEW.content_hash THEN
          RAISE EXCEPTION 'Invalid or stale embedding chunk';
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER trg_guard_embedding_chunk BEFORE INSERT ON app.knowledge_embedding_chunks
        FOR EACH ROW EXECUTE FUNCTION app.guard_embedding_chunk();

      CREATE FUNCTION app.invalidate_knowledge_embeddings() RETURNS trigger
      LANGUAGE plpgsql SET search_path = pg_catalog AS $$
      BEGIN
        UPDATE app.knowledge_embedding_generations SET state = 'invalidated'
          WHERE knowledge_source_id = NEW.id AND state IN ('preparing','published');
        RETURN NEW;
      END $$;
      CREATE TRIGGER trg_invalidate_knowledge_embeddings AFTER UPDATE ON app.knowledge_sources
        FOR EACH ROW EXECUTE FUNCTION app.invalidate_knowledge_embeddings();

      CREATE VIEW app.published_knowledge_embeddings WITH (security_barrier = true) AS
        SELECT g.id AS generation_id, g.knowledge_source_id,
          to_char(g.source_updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS source_revision,
          g.source_hash, g.model_id, g.model_revision, g.tokenizer_revision, g.preprocessing_version,
          g.dimensions, g.max_input_tokens, g.chunking_version, g.chunking_runtime, g.max_chunk_size, g.overlap,
          c.position, c.start_offset, c.end_offset, c.content, c.content_hash, c.token_count, c.embedding
        FROM app.knowledge_embedding_generations g
        JOIN app.knowledge_embedding_chunks c ON c.generation_id = g.id
        JOIN app.knowledge_sources s ON s.id = g.knowledge_source_id
        WHERE g.state = 'published' AND s.deleted_at IS NULL AND s.updated_at = g.source_updated_at
          AND g.source_hash = encode(sha256(convert_to(s.content, 'UTF8')), 'hex');

      REVOKE ALL ON TABLE app.knowledge_embedding_generations, app.knowledge_embedding_chunks,
        app.published_knowledge_embeddings FROM PUBLIC, jarvis_app;
      GRANT SELECT, INSERT ON TABLE app.knowledge_embedding_generations TO jarvis_app;
      GRANT UPDATE (state) ON TABLE app.knowledge_embedding_generations TO jarvis_app;
      GRANT INSERT ON TABLE app.knowledge_embedding_chunks TO jarvis_app;
      GRANT SELECT ON TABLE app.published_knowledge_embeddings TO jarvis_app;
      REVOKE ALL ON FUNCTION app.embedding_utf16_length(TEXT), app.embedding_utf16_slice(TEXT,INTEGER,INTEGER),
        app.guard_embedding_generation(), app.guard_embedding_chunk(), app.invalidate_knowledge_embeddings()
        FROM PUBLIC, jarvis_app;
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`
      DO $$ BEGIN
        IF current_user <> 'jarvis_migrator' THEN RAISE EXCEPTION 'Embedding rollback requires migrator'; END IF;
        LOCK TABLE app.knowledge_embedding_generations, app.knowledge_embedding_chunks IN ACCESS EXCLUSIVE MODE;
        IF EXISTS (SELECT 1 FROM app.knowledge_embedding_generations)
          OR EXISTS (SELECT 1 FROM app.knowledge_embedding_chunks) THEN
          RAISE EXCEPTION 'Embedding rollback requires empty derived tables';
        END IF;
      END $$;
      DROP VIEW app.published_knowledge_embeddings;
      DROP TRIGGER trg_invalidate_knowledge_embeddings ON app.knowledge_sources;
      DROP TABLE app.knowledge_embedding_chunks;
      DROP TABLE app.knowledge_embedding_generations;
      DROP FUNCTION app.invalidate_knowledge_embeddings();
      DROP FUNCTION app.guard_embedding_chunk();
      DROP FUNCTION app.guard_embedding_generation();
      DROP FUNCTION app.embedding_utf16_slice(TEXT,INTEGER,INTEGER);
      DROP FUNCTION app.embedding_utf16_length(TEXT);
    `);
  }
}
