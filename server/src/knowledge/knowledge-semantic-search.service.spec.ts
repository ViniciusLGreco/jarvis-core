import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import type { DataSource, QueryRunner } from 'typeorm';
import { CreateKnowledgeEmbeddings1795867200000 } from '../database/migrations/1795867200000-CreateKnowledgeEmbeddings.js';
import { EmbeddingClient } from './embedding-client.js';
import type { ExactEmbeddingTokenizer } from './embedding-contract.js';
import { KNOWLEDGE_SOURCE_TYPES } from './entities/knowledge-source.entity.js';
import { LOCAL_E5_MODEL } from './local-e5-profile.js';
import { KnowledgeSemanticSearchService } from './knowledge-semantic-search.service.js';
import { KnowledgeModule } from './knowledge.module.js';

// A regression must fail if retrieval starts importing the native model runtime.
vi.mock('onnxruntime-node', () => {
  throw new Error('Retrieval must not load native inference');
});

const sourceA = '10000000-0000-4000-8000-000000000001';
const sourceB = '20000000-0000-4000-8000-000000000001';
const generationId = '30000000-0000-4000-8000-000000000001';
const unit = () => [1, ...Array<number>(383).fill(0)];
const queryInput = () => ({
  model: LOCAL_E5_MODEL,
  kind: 'query',
  tokenCount: 8,
  vector: unit(),
});
const row = (similarity = 1, knowledgeSourceId = sourceA, index = 0) => ({
  knowledgeSourceId,
  generationId,
  sourceType: 'note',
  index,
  startOffset: 0,
  endOffset: 7,
  text: 'Ação 😀',
  similarity,
});
function fixture(rows: unknown = []) {
  const query = vi.fn().mockResolvedValue(rows);
  const service = new KnowledgeSemanticSearchService({
    query,
  } as unknown as DataSource);
  return {
    service,
    query,
    sql: () => String(query.mock.calls[0]![0]),
    parameters: () => query.mock.calls[0]![1] as unknown[],
  };
}

describe('Knowledge semantic retrieval — offline SQL and service contracts', () => {
  it('checks exact source/generation pairs with the published view rules, without vectors or content output', async () => {
    const pair = { knowledgeSourceId: sourceA, generationId };
    const f = fixture([pair]);
    expect(await f.service.checkPublishedReferences([pair, pair])).toEqual([
      pair,
    ]);
    expect(f.parameters()).toEqual([[sourceA], [generationId]]);
    expect(f.sql()).toContain(
      'g.knowledge_source_id = requested.source_id AND g.id = requested.generation_id',
    );
    expect(f.sql()).toContain("g.state = 'published' AND s.deleted_at IS NULL");
    expect(f.sql()).toContain('s.updated_at = g.source_updated_at');
    expect(f.sql()).toContain(
      "g.source_hash = pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(s.content, 'UTF8')), 'hex')",
    );
    expect(f.sql()).not.toContain(sourceA);
    expect(f.sql()).not.toMatch(
      /\b(INSERT|UPDATE|DELETE|vector|embedding|similarity)\b/i,
    );
    expect(f.query).toHaveBeenCalledTimes(1);
  });
  it('does not query for an empty set or invalid external identities', async () => {
    const f = fixture();
    expect(await f.service.checkPublishedReferences([])).toEqual([]);
    for (const value of [
      null,
      [{ knowledgeSourceId: "' OR TRUE", generationId }],
      Array(401).fill({ knowledgeSourceId: sourceA, generationId }),
    ])
      await expect(
        f.service.checkPublishedReferences(value),
      ).rejects.toMatchObject({ code: 'INVALID_QUERY' });
    expect(f.query).not.toHaveBeenCalled();
  });
  it.each(
    [[], [{ knowledgeSourceId: sourceA, generationId }]].map((valid) => ({
      valid,
    })),
  )(
    'preserves the database subset of still-published identities',
    async ({ valid }) => {
      const f = fixture(valid);
      expect(
        await f.service.checkPublishedReferences([
          { knowledgeSourceId: sourceA, generationId },
          { knowledgeSourceId: sourceB, generationId },
        ]),
      ).toEqual(valid);
    },
  );
  it.each(
    [
      [{ knowledgeSourceId: sourceB, generationId }],
      [{ knowledgeSourceId: sourceA, generationId: sourceB }],
      [
        { knowledgeSourceId: sourceA, generationId },
        { knowledgeSourceId: sourceA, generationId },
      ],
      [{ knowledgeSourceId: sourceA }],
    ].map((invalid) => ({ invalid })),
  )(
    'fails closed on malformed, duplicate or foreign SQL results',
    async ({ invalid }) => {
      const f = fixture(invalid);
      await expect(
        f.service.checkPublishedReferences([
          { knowledgeSourceId: sourceA, generationId },
        ]),
      ).rejects.toMatchObject({ code: 'DATABASE_FAILED' });
    },
  );
  it('does not expose driver errors from the final metadata query', async () => {
    const f = fixture();
    f.query.mockRejectedValue(new Error('PRIVATE_SQL_AND_CREDENTIAL'));
    await expect(
      f.service.checkPublishedReferences([
        { knowledgeSourceId: sourceA, generationId },
      ]),
    ).rejects.toMatchObject({
      code: 'DATABASE_FAILED',
      message: 'Semantic search failed: DATABASE_FAILED.',
    });
  });
  it('exports an internal provider and constructs without querying or loading E5', () => {
    const f = fixture();
    expect(f.query).not.toHaveBeenCalled();
    expect(Reflect.getMetadata('providers', KnowledgeModule)).toContain(
      KnowledgeSemanticSearchService,
    );
    expect(Reflect.getMetadata('exports', KnowledgeModule)).toContain(
      KnowledgeSemanticSearchService,
    );
    expect(Reflect.getMetadata('controllers', KnowledgeModule)).toHaveLength(1);
  });

  it('uses cosine similarity in SQL and preserves the ranked results without returning vectors', async () => {
    // Known cosine scores for unit vectors: parallel, orthogonal, opposite.
    // Rows are database fixtures; no PostgreSQL operator is executed here.
    const rows = [row(1), row(0, sourceB), row(-1, sourceB, 1)];
    const f = fixture(rows);
    expect(await f.service.search(queryInput())).toEqual(rows);
    expect(f.sql()).toContain(
      '1 - (p.embedding OPERATOR(public.<=>) $1::public.vector(384)) AS similarity',
    );
    expect(f.sql()).toContain('ORDER BY similarity DESC');
    expect(f.sql()).not.toContain('embedding::text');
    expect(f.sql()).not.toMatch(
      /\b(HNSW|IVFFlat|CREATE|INSERT|UPDATE|DELETE)\b/i,
    );
  });
  it('reads the source title in the existing join without extra queries or private metadata', async () => {
    const expected = [{ ...row(), sourceTitle: 'Título da fonte 😀' }];
    const f = fixture(expected);
    expect(await f.service.search(queryInput())).toEqual(expected);
    expect(f.sql()).toContain('s.title AS "sourceTitle"');
    expect(f.sql()).not.toMatch(/s\.(metadata|source_url|tags)/i);
    expect(f.query).toHaveBeenCalledTimes(1);
  });
  it.each(['', ' ', 'x'.repeat(201)])(
    'rejects invalid source title without exposing it',
    async (sourceTitle) => {
      const f = fixture([{ ...row(), sourceTitle }]);
      await expect(f.service.search(queryInput())).rejects.toMatchObject({
        code: 'DATABASE_FAILED',
      });
    },
  );

  it('orders ties by knowledge UUID, chunk position, then generation UUID', async () => {
    const expected = [
      row(0.5, sourceA, 0),
      row(0.5, sourceA, 1),
      row(0.5, sourceB, 0),
    ];
    const f = fixture(expected);
    expect(await f.service.search(queryInput())).toEqual(expected);
    expect(await f.service.search(queryInput())).toEqual(expected);
    expect(f.sql()).toContain(
      'ORDER BY similarity DESC, p.knowledge_source_id ASC, p.position ASC, p.generation_id ASC',
    );
    expect(f.query.mock.calls[0]).toEqual(f.query.mock.calls[1]);
  });

  it('binds vector, every profile component, optional type and default limit', async () => {
    const f = fixture();
    await f.service.search(queryInput());
    expect(f.parameters()).toEqual([
      JSON.stringify(unit()),
      LOCAL_E5_MODEL.modelId,
      LOCAL_E5_MODEL.revision,
      LOCAL_E5_MODEL.tokenizerRevision,
      LOCAL_E5_MODEL.preprocessingVersion,
      384,
      512,
      'grapheme-window-v1',
      `icu-${process.versions.icu}/unicode-${process.versions.unicode}`,
      null,
      10,
    ]);
    const sql = f.sql();
    expect(sql).toContain(
      'p.model_id = $2 AND p.model_revision = $3 AND p.tokenizer_revision = $4',
    );
    expect(sql).toContain(
      'p.preprocessing_version = $5 AND p.dimensions = $6 AND p.max_input_tokens = $7',
    );
    expect(sql).toContain(
      'p.chunking_version = $8 AND p.chunking_runtime = $9',
    );
    expect(sql).toContain('LIMIT $11');
    expect(sql).not.toContain(LOCAL_E5_MODEL.revision);
    expect(sql).not.toContain(JSON.stringify(unit()));
  });

  it.each([1, 20])('accepts bounded limit %s', async (limit) => {
    const f = fixture();
    await f.service.search(queryInput(), { limit });
    expect(f.parameters().at(-1)).toBe(limit);
  });

  it.each([0, -1, 21, 1.5, NaN, Infinity, '10', null])(
    'rejects invalid limit %s before DB access',
    async (limit) => {
      const f = fixture();
      await expect(
        f.service.search(queryInput(), { limit }),
      ).rejects.toMatchObject({ code: 'INVALID_OPTIONS' });
      expect(f.query).not.toHaveBeenCalled();
    },
  );

  it.each(KNOWLEDGE_SOURCE_TYPES)(
    'binds the optional %s filter',
    async (sourceType) => {
      const f = fixture();
      await f.service.search(queryInput(), { sourceType });
      expect(f.parameters()[9]).toBe(sourceType);
      expect(f.sql()).toContain(
        '($10::text IS NULL OR s.source_type = $10::text)',
      );
      expect(f.sql()).not.toContain(`'${sourceType}'`);
    },
  );

  it.each([
    { sourceType: "note' OR true--" },
    { sourceType: 'unknown' },
    { sourceType: null },
    { includeDeleted: true },
    null,
  ])('rejects invalid filter/options %#', async (options) => {
    const f = fixture();
    await expect(f.service.search(queryInput(), options)).rejects.toMatchObject(
      { code: 'INVALID_OPTIONS' },
    );
    expect(f.query).not.toHaveBeenCalled();
  });

  it.each([
    { vector: [] },
    { vector: [1] },
    { vector: Array<number>(385).fill(1) },
    { vector: Array<number>(384).fill(0) },
    { vector: [NaN, ...unit().slice(1)] },
    { vector: [Infinity, ...unit().slice(1)] },
    { vector: [Number.MAX_VALUE, ...unit().slice(1)] },
    { vector: [Number.MIN_VALUE, ...unit().slice(1)] },
    { vector: [2, ...unit().slice(1)] },
    { vector: new Float32Array(unit()) },
    { vector: '[1,2,3]' },
    { vector: null },
  ])(
    'rejects invalid dimension, value, norm or float32 conversion %#',
    async ({ vector }) => {
      const f = fixture();
      await expect(
        f.service.search({ ...queryInput(), vector }),
      ).rejects.toMatchObject({ code: 'INVALID_VECTOR' });
      expect(f.query).not.toHaveBeenCalled();
    },
  );

  it('converts to float32 without normalizing or mutating the query', async () => {
    const vector = Array<number>(384).fill(0);
    vector[0] = Math.SQRT1_2;
    vector[1] = Math.SQRT1_2;
    const snapshot = [...vector];
    const f = fixture();
    await f.service.search({ ...queryInput(), vector });
    expect(JSON.parse(String(f.parameters()[0]))).toEqual(
      Array.from(Float32Array.from(vector)),
    );
    expect(vector).toEqual(snapshot);
  });

  it.each([
    'modelId',
    'revision',
    'tokenizerRevision',
    'preprocessingVersion',
    'documentPrefix',
    'queryPrefix',
  ])('rejects incompatible %s before SQL', async (field) => {
    const f = fixture();
    await expect(
      f.service.search({
        ...queryInput(),
        model: { ...LOCAL_E5_MODEL, [field]: 'incompatible' },
      }),
    ).rejects.toMatchObject({ code: 'INCOMPATIBLE_MODEL' });
    expect(f.query).not.toHaveBeenCalled();
  });

  it.each([{ dimensions: 1536 }, { maxInputTokens: 1024 }, { unknown: true }])(
    'rejects incompatible model structure %#',
    async (change) => {
      const f = fixture();
      await expect(
        f.service.search({
          ...queryInput(),
          model: { ...LOCAL_E5_MODEL, ...change },
        }),
      ).rejects.toMatchObject({ code: 'INCOMPATIBLE_MODEL' });
      expect(f.query).not.toHaveBeenCalled();
    },
  );

  it.each(
    [
      null,
      [],
      unit(),
      {},
      { ...queryInput(), kind: 'document' },
      { ...queryInput(), tokenCount: 513 },
      { ...queryInput(), tokenCount: 0 },
      { ...queryInput(), text: 'Unknown extra field' },
    ].map((query) => ({ query })),
  )('rejects malformed/document embeddings %#', async ({ query }) => {
    const f = fixture();
    await expect(f.service.search(query)).rejects.toMatchObject({
      code: 'INVALID_QUERY',
    });
    expect(f.query).not.toHaveBeenCalled();
  });

  it.each([
    ['soft-deleted knowledge', 's.deleted_at IS NULL'],
    ['invalidated generation', "g.state = 'published'"],
    ['preparing generation', "g.state = 'published'"],
    ['stale source revision', 's.updated_at = g.source_updated_at'],
    [
      'stale source hash',
      "g.source_hash = encode(sha256(convert_to(s.content, 'UTF8')), 'hex')",
    ],
  ])(
    'retains the SQL visibility boundary for %s',
    async (_case, requiredPredicate) => {
      // Inspect actual migration/view SQL. Mock rows do not emulate SQL filtering.
      const runner = { query: vi.fn().mockResolvedValue([]) };
      await new CreateKnowledgeEmbeddings1795867200000().up(
        runner as unknown as QueryRunner,
      );
      const migration = String(runner.query.mock.calls[0]![0]);
      const view = migration.slice(
        migration.indexOf('CREATE VIEW app.published_knowledge_embeddings'),
        migration.indexOf('REVOKE ALL ON TABLE'),
      );
      expect(view).toContain(requiredPredicate);
      const f = fixture();
      expect(await f.service.search(queryInput())).toEqual([]);
      expect(f.sql()).toContain('FROM app.published_knowledge_embeddings p');
      expect(f.sql()).toContain('s.deleted_at IS NULL');
      expect(f.sql()).not.toMatch(
        /app\.knowledge_embedding_(chunks|generations)/,
      );
    },
  );

  it('returns an empty list without fallback or inference when there are no matches', async () => {
    const f = fixture();
    expect(await f.service.search(queryInput())).toEqual([]);
    expect(f.query).toHaveBeenCalledTimes(1);
  });

  it('accepts EmbeddingClient.embedQuery unchanged and does not duplicate preprocessing', async () => {
    const encode = vi
      .fn()
      .mockResolvedValue({ tokenIds: [0, 1, 2], truncated: false });
    const tokenizer: ExactEmbeddingTokenizer = {
      modelId: LOCAL_E5_MODEL.modelId,
      revision: LOCAL_E5_MODEL.tokenizerRevision,
      counting: 'exact',
      encode,
    };
    const embed = vi.fn().mockResolvedValue(unit());
    const client = new EmbeddingClient(
      { model: LOCAL_E5_MODEL, embed },
      tokenizer,
    );
    const result = await client.embedQuery('Pergunta sintética em português.');
    const f = fixture([row()]);
    await f.service.search(result);
    expect(encode).toHaveBeenCalledTimes(1);
    expect(encode.mock.calls[0]![0]).toBe(
      'query: Pergunta sintética em português.',
    );
    expect(embed).toHaveBeenCalledTimes(1);
    expect(result.kind).toBe('query');
    expect(result.tokenCount).toBe(3);
    expect(f.parameters()[0]).toBe(JSON.stringify(result.vector));
  });

  it.each([
    { similarity: NaN },
    { similarity: Infinity },
    { similarity: 1.1 },
    { similarity: null },
    { endOffset: 99 },
    { index: -1 },
    { vector: unit() },
  ])(
    'rejects invalid DB results without exposing payloads %#',
    async (change) => {
      const f = fixture([{ ...row(), ...change }]);
      await expect(f.service.search(queryInput())).rejects.toMatchObject({
        code: 'DATABASE_FAILED',
      });
    },
  );

  it('rejects a DB result larger than the requested limit', async () => {
    const f = fixture([row(), row(0.9, sourceB)]);
    await expect(
      f.service.search(queryInput(), { limit: 1 }),
    ).rejects.toMatchObject({ code: 'DATABASE_FAILED' });
  });

  it('sanitizes database failures, does not retry or log sensitive data', async () => {
    const f = fixture();
    f.query.mockRejectedValue(
      new Error('Sensitive synthetic SQL and vector payload'),
    );
    const log = vi.spyOn(console, 'error');
    try {
      const failure: unknown = await f.service
        .search(queryInput())
        .catch((error: unknown) => error);
      expect(failure).toMatchObject({
        name: 'SemanticSearchError',
        code: 'DATABASE_FAILED',
        message: 'Semantic search failed: DATABASE_FAILED.',
      });
      expect(failure).not.toHaveProperty('cause');
      expect(log).not.toHaveBeenCalled();
      expect(f.query).toHaveBeenCalledTimes(1);
    } finally {
      log.mockRestore();
    }
  });
});
