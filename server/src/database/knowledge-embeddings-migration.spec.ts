import { describe, expect, it, vi } from 'vitest';
import type { QueryRunner } from 'typeorm';
import { CreateKnowledgeEmbeddings1795867200000 } from './migrations/1795867200000-CreateKnowledgeEmbeddings.js';

/** SQL contracts only: no connection, DDL, container or migration is executed. */
async function sql(direction: 'up' | 'down'): Promise<string> {
  const query = vi.fn().mockResolvedValue(undefined);
  await new CreateKnowledgeEmbeddings1795867200000()[direction]({
    query,
  } as unknown as QueryRunner);
  return String(query.mock.calls[0]![0]);
}

describe('Embedding migration — offline SQL contracts', () => {
  it('requires migrator, UTF8 and existing pgvector without installing an extension', async () => {
    const up = await sql('up');
    expect(up).toContain("current_user <> 'jarvis_migrator'");
    expect(up).toContain("current_setting('server_encoding') <> 'UTF8'");
    expect(up).toContain("e.extname = 'vector' AND n.nspname = 'public'");
    expect(up).not.toMatch(
      /CREATE EXTENSION|CREATE ROLE|ALTER ROLE|GRANT .*jarvis_admin/i,
    );
  });
  it('declares ordered immutable chunks, native vector dimensions and a single published generation', async () => {
    const up = await sql('up');
    expect(up).toContain('embedding public.vector(384) NOT NULL');
    expect(up).toContain('abs(public.vector_norm(embedding) - 1) < 0.00001');
    expect(up).toContain('PRIMARY KEY (generation_id, position)');
    expect(up).toContain('ON DELETE RESTRICT');
    expect(up).toMatch(/CREATE UNIQUE INDEX[\s\S]*WHERE state = 'published'/);
    expect(up).toContain(
      "RAISE EXCEPTION 'Embedding generation metadata is immutable'",
    );
    expect(up).toContain('token_count BETWEEN 1 AND 512');
  });
  it('pins revisions, chunking version and hash checks to current profiles', async () => {
    const up = await sql('up');
    expect(up).toContain(
      "model_revision = '761b726dd34fb83930e26aab4e9ac3899aa1fa78'",
    );
    expect(up).toContain('tokenizer_revision = model_revision');
    expect(up).toContain("chunking_version = 'grapheme-window-v1'");
    expect(up).toContain(
      "encode(sha256(convert_to(NEW.content, 'UTF8')), 'hex') <> NEW.content_hash",
    );
  });
  it('enforces UTF16 slices including astral codepoints and full ordered coverage', async () => {
    const up = await sql('up');
    expect(up).toContain('octet_length(symbol) = 4 THEN 2 ELSE 1');
    expect(up).toContain(
      'NEW.end_offset - NEW.start_offset <> app.embedding_utf16_length(NEW.content)',
    );
    expect(up).toContain(
      'app.embedding_utf16_slice(source_row.content, NEW.start_offset, NEW.end_offset) <> NEW.content',
    );
    expect(up).toContain('actual_count <> NEW.expected_chunks');
    expect(up).toContain('position <> ordinal');
    expect(up).toContain('start_offset > previous_end');
    expect(up).toContain('start_offset <= previous_start');
    expect(up).toContain('end_offset <= previous_end');
    expect(up).toContain('app.embedding_utf16_length(source_row.content)');
  });
  it('hides partial, stale and deleted-source embeddings and invalidates on every source update', async () => {
    const up = await sql('up');
    expect(up).toContain('WITH (security_barrier = true)');
    expect(up).toContain(
      "WHERE g.state = 'published' AND s.deleted_at IS NULL AND s.updated_at = g.source_updated_at",
    );
    expect(up).toContain(
      "g.source_hash = encode(sha256(convert_to(s.content, 'UTF8')), 'hex')",
    );
    expect(up).toContain('AFTER UPDATE ON app.knowledge_sources');
    expect(up).toContain("SET state = 'invalidated'");
    expect(up).toContain(
      "OR (OLD.state = 'published' AND NEW.state = 'invalidated')",
    );
  });
  it('grants application only required operations, keeping chunks inaccessible except through view', async () => {
    const up = await sql('up');
    expect(up).toContain(
      'GRANT SELECT, INSERT ON TABLE app.knowledge_embedding_generations TO jarvis_app',
    );
    expect(up).toContain(
      'GRANT UPDATE (state) ON TABLE app.knowledge_embedding_generations TO jarvis_app',
    );
    expect(up).toContain(
      'GRANT INSERT ON TABLE app.knowledge_embedding_chunks TO jarvis_app',
    );
    expect(up).toContain(
      'GRANT SELECT ON TABLE app.published_knowledge_embeddings TO jarvis_app',
    );
    expect(up).not.toMatch(
      /GRANT (?:SELECT|UPDATE|DELETE|ALL|CREATE).*ON TABLE app\.knowledge_embedding_chunks/,
    );
    expect(up).not.toMatch(/GRANT (?:DELETE|CREATE|EXECUTE)/);
    expect(
      up.match(/SECURITY DEFINER SET search_path = pg_catalog/g),
    ).toHaveLength(2);
    expect(up).toContain('FROM PUBLIC, jarvis_app');
  });
  it('locks original source before generation during chunk insertion', async () => {
    const up = await sql('up');
    const guard = up.slice(
      up.indexOf('CREATE FUNCTION app.guard_embedding_chunk'),
    );
    expect(guard.indexOf('FOR UPDATE OF s')).toBeLessThan(
      guard.indexOf('WHERE id = NEW.generation_id FOR UPDATE'),
    );
  });
  it('rolls back only empty derived tables under exclusive locks and never destroys knowledge', async () => {
    const down = await sql('down');
    expect(down).toContain("current_user <> 'jarvis_migrator'");
    expect(down).toContain('IN ACCESS EXCLUSIVE MODE');
    expect(down.indexOf('IN ACCESS EXCLUSIVE MODE')).toBeLessThan(
      down.indexOf('IF EXISTS'),
    );
    expect(down).toContain('Embedding rollback requires empty derived tables');
    expect(down).not.toMatch(
      /CASCADE|DELETE FROM|TRUNCATE|DROP TABLE app\.knowledge_sources/,
    );
    expect(down).toContain(
      'DROP TRIGGER trg_invalidate_knowledge_embeddings ON app.knowledge_sources',
    );
  });
});
