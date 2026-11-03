import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateKnowledgeSources1793661623318 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE app.knowledge_sources (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        title VARCHAR(200) NOT NULL,
        content TEXT NOT NULL,
        source_type VARCHAR(40) NOT NULL,
        source_url TEXT NULL,
        tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        deleted_at TIMESTAMPTZ NULL,

        CONSTRAINT ck_knowledge_sources_title
          CHECK (char_length(btrim(title)) > 0),

        CONSTRAINT ck_knowledge_sources_content
          CHECK (char_length(btrim(content)) > 0),

        CONSTRAINT ck_knowledge_sources_source_type
          CHECK (source_type IN ('note', 'web_page', 'document', 'meeting')),

        CONSTRAINT ck_knowledge_sources_source_url
          CHECK (source_url IS NULL OR char_length(btrim(source_url)) > 0),

        CONSTRAINT ck_knowledge_sources_tags_limit
          CHECK (cardinality(tags) <= 20),

        CONSTRAINT ck_knowledge_sources_tags_no_null
          CHECK (
            array_position(tags, NULL) IS NULL
            AND array_position(tags, '') IS NULL
          ),

        CONSTRAINT ck_knowledge_sources_metadata
          CHECK (jsonb_typeof(metadata) = 'object')
      );
    `);

    await queryRunner.query(`
      CREATE INDEX idx_knowledge_sources_created_at
      ON app.knowledge_sources (created_at DESC)
      WHERE deleted_at IS NULL;
    `);

    await queryRunner.query(`
      CREATE INDEX idx_knowledge_sources_source_type
      ON app.knowledge_sources (source_type, created_at DESC)
      WHERE deleted_at IS NULL;
    `);

    await queryRunner.query(`
      CREATE INDEX idx_knowledge_sources_tags
      ON app.knowledge_sources USING GIN (tags)
      WHERE deleted_at IS NULL;
    `);

    await queryRunner.query(`
      CREATE FUNCTION app.knowledge_sources_set_updated_at()
      RETURNS TRIGGER
      LANGUAGE plpgsql
      AS $$
      BEGIN
        NEW.updated_at := CURRENT_TIMESTAMP;
        RETURN NEW;
      END;
      $$;
    `);

    await queryRunner.query(`
      CREATE TRIGGER trg_knowledge_sources_updated_at
      BEFORE UPDATE ON app.knowledge_sources
      FOR EACH ROW
      EXECUTE FUNCTION app.knowledge_sources_set_updated_at();
    `);

    await queryRunner.query(`
      REVOKE ALL ON TABLE app.knowledge_sources
      FROM PUBLIC, jarvis_app;
    `);

    await queryRunner.query(`
      GRANT SELECT, INSERT, UPDATE
      ON TABLE app.knowledge_sources
      TO jarvis_app;
    `);

    await queryRunner.query(`
      REVOKE ALL ON FUNCTION app.knowledge_sources_set_updated_at()
      FROM PUBLIC;
    `);

    await queryRunner.query(`
      GRANT EXECUTE ON FUNCTION app.knowledge_sources_set_updated_at()
      TO jarvis_app;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE IF EXISTS app.knowledge_sources;
    `);

    await queryRunner.query(`
      DROP FUNCTION IF EXISTS app.knowledge_sources_set_updated_at();
    `);
  }
}
