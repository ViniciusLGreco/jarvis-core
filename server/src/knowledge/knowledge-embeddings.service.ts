import { Injectable } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { DataSource, type EntityManager } from 'typeorm';
import { z } from 'zod';
import {
  parseEmbeddingModel,
  validateEmbeddingVector,
} from './embedding-contract.js';
import { LOCAL_E5_MODEL } from './local-e5-profile.js';
import { chunkKnowledgeText, TEXT_CHUNKING_VERSION } from './text-chunker.js';

const uuid = z.uuid();
const pendingOptionsSchema = z
  .strictObject({
    after: uuid.optional(),
    limit: z.int().min(1).max(32).default(8),
    maxChunkSize: z.int().min(1),
    overlap: z.int().min(0),
  })
  .refine((value) => value.overlap < value.maxChunkSize);
const hashSchema = z.string().regex(/^[0-9a-f]{64}$/);
const revision = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
const optionsSchema = z
  .strictObject({
    maxChunkSize: z.int().min(1).default(1_000),
    overlap: z.int().min(0).default(150),
    maxContentBytes: z.int().min(1).max(65_536).optional(),
    maxChunks: z.int().min(1).max(384).optional(),
  })
  .refine((value) => value.overlap < value.maxChunkSize);
const chunkSchema = z.strictObject({
  knowledgeSourceId: uuid,
  index: z.int().min(0),
  text: z.string(),
  startOffset: z.int().min(0),
  endOffset: z.int().min(1),
});
const itemSchema = z.strictObject({
  chunk: chunkSchema,
  embedding: z.strictObject({
    model: z.unknown(),
    kind: z.literal('document'),
    tokenCount: z.int().min(1).max(512),
    vector: z.unknown(),
  }),
});
const sourceSchema = z.object({
  id: uuid,
  content: z.string(),
  sourceRevision: revision,
  deleted: z.boolean(),
});
const generationSchema = z.object({
  id: uuid,
  knowledgeSourceId: uuid,
  sourceRevision: revision,
  sourceHash: hashSchema,
  modelId: z.string(),
  modelRevision: z.string(),
  tokenizerRevision: z.string(),
  preprocessingVersion: z.string(),
  dimensions: z.number(),
  maxInputTokens: z.number(),
  chunkingVersion: z.string(),
  chunkingRuntime: z.string(),
  maxChunkSize: z.int().min(1),
  overlap: z.int().min(0),
  expectedChunks: z.int().min(1),
  state: z.enum(['preparing', 'published', 'invalidated']),
});
type Generation = z.infer<typeof generationSchema>;

export type KnowledgeEmbeddingErrorCode =
  | 'INVALID_INPUT'
  | 'SOURCE_UNAVAILABLE'
  | 'GENERATION_UNAVAILABLE'
  | 'STALE_GENERATION'
  | 'INCOMPLETE_GENERATION'
  | 'INCOMPATIBLE_MODEL'
  | 'INVALID_VECTOR'
  | 'CONTENT_LIMIT_EXCEEDED'
  | 'ABORTED'
  | 'PERSISTENCE_FAILED';

/** Fixed diagnostics; never retain SQL errors, content, credentials or vectors. */
export class KnowledgeEmbeddingError extends Error {
  constructor(readonly code: KnowledgeEmbeddingErrorCode) {
    super(`Knowledge embedding operation failed: ${code}.`);
    this.name = 'KnowledgeEmbeddingError';
  }
}

export const knowledgeContentHash = (text: string): string =>
  createHash('sha256').update(text, 'utf8').digest('hex');
const chunkingRuntime = `icu-${process.versions.icu}/unicode-${process.versions.unicode}`;
const generationColumns = `id, knowledge_source_id AS "knowledgeSourceId",
  to_char(source_updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "sourceRevision",
  source_hash AS "sourceHash", model_id AS "modelId", model_revision AS "modelRevision",
  tokenizer_revision AS "tokenizerRevision", preprocessing_version AS "preprocessingVersion",
  dimensions, max_input_tokens AS "maxInputTokens", chunking_version AS "chunkingVersion",
  chunking_runtime AS "chunkingRuntime", max_chunk_size AS "maxChunkSize", overlap,
  expected_chunks AS "expectedChunks", state`;

function requireModel(input: unknown): void {
  try {
    const model = parseEmbeddingModel(input);
    if (
      Object.keys(LOCAL_E5_MODEL).some(
        (key) =>
          model[key as keyof typeof model] !==
          LOCAL_E5_MODEL[key as keyof typeof model],
      )
    ) {
      throw new Error();
    }
  } catch {
    throw new KnowledgeEmbeddingError('INCOMPATIBLE_MODEL');
  }
}

/** pgvector stores float32: validate after conversion as well as before it. */
function storageVector(input: unknown): readonly number[] {
  try {
    const vector = Array.from(
      Float32Array.from(validateEmbeddingVector(input, 384)),
    );
    validateEmbeddingVector(vector, 384);
    if (Math.abs(Math.hypot(...vector) - 1) >= 0.00001) throw new Error();
    return vector;
  } catch {
    throw new KnowledgeEmbeddingError('INVALID_VECTOR');
  }
}

function requireGenerationProfile(generation: Generation): void {
  requireModel({
    ...LOCAL_E5_MODEL,
    modelId: generation.modelId,
    revision: generation.modelRevision,
    tokenizerRevision: generation.tokenizerRevision,
    preprocessingVersion: generation.preprocessingVersion,
    dimensions: generation.dimensions,
    maxInputTokens: generation.maxInputTokens,
  });
  if (
    generation.chunkingVersion !== TEXT_CHUNKING_VERSION ||
    generation.chunkingRuntime !== chunkingRuntime
  ) {
    throw new KnowledgeEmbeddingError('STALE_GENERATION');
  }
}

/** Internal operations only. Inference happens outside these short transactions. */
@Injectable()
export class KnowledgeEmbeddingsService {
  constructor(private readonly dataSource: DataSource) {}

  /** Metadata-only keyset discovery. Existing publication guards guarantee completeness. */
  async findPending(options: unknown): Promise<{ id: string }[]> {
    const parsed = pendingOptionsSchema.safeParse(options);
    if (!parsed.success) throw new KnowledgeEmbeddingError('INVALID_INPUT');
    const { limit, maxChunkSize, overlap } = parsed.data;
    const after = parsed.data.after?.toLowerCase();
    return this.safe(async () => {
      const raw: unknown = await this.dataSource.query(
        `/* embeddings:pending */ SELECT s.id FROM app.knowledge_sources s
        WHERE s.deleted_at IS NULL AND ($1::uuid IS NULL OR s.id > $1::uuid)
          AND NOT EXISTS (
            SELECT 1 FROM app.knowledge_embedding_generations g
            WHERE g.knowledge_source_id = s.id AND g.state = 'published'
              AND g.source_updated_at = s.updated_at
              AND g.source_hash = pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(s.content, 'UTF8')), 'hex')
              AND g.model_id = $2 AND g.model_revision = $3 AND g.tokenizer_revision = $4
              AND g.preprocessing_version = $5 AND g.dimensions = $6 AND g.max_input_tokens = $7
              AND g.chunking_version = $8 AND g.chunking_runtime = $9
              AND g.max_chunk_size = $10 AND g.overlap = $11)
        ORDER BY s.id ASC LIMIT $12`,
        [
          after ?? null,
          LOCAL_E5_MODEL.modelId,
          LOCAL_E5_MODEL.revision,
          LOCAL_E5_MODEL.tokenizerRevision,
          LOCAL_E5_MODEL.preprocessingVersion,
          LOCAL_E5_MODEL.dimensions,
          LOCAL_E5_MODEL.maxInputTokens,
          TEXT_CHUNKING_VERSION,
          chunkingRuntime,
          maxChunkSize,
          overlap,
          limit,
        ],
      );
      const rows = z
        .array(z.strictObject({ id: uuid.transform((id) => id.toLowerCase()) }))
        .max(limit)
        .parse(raw);
      let previous = after;
      for (const row of rows) {
        if (previous && row.id <= previous)
          throw new KnowledgeEmbeddingError('PERSISTENCE_FAILED');
        previous = row.id;
      }
      return rows;
    });
  }

  async prepare(
    knowledgeSourceId: unknown,
    options: unknown = {},
    signal?: AbortSignal,
  ) {
    const id = uuid.safeParse(knowledgeSourceId);
    const parsedOptions = optionsSchema.safeParse(options);
    if (!id.success || !parsedOptions.success)
      throw new KnowledgeEmbeddingError('INVALID_INPUT');
    return this.safe(() =>
      this.dataSource.transaction(async (manager) => {
        this.checkAbort(signal);
        const source = await this.lockSource(manager, id.data);
        this.checkAbort(signal);
        if (source.deleted)
          throw new KnowledgeEmbeddingError('SOURCE_UNAVAILABLE');
        const { maxChunkSize, overlap, maxContentBytes, maxChunks } =
          parsedOptions.data;
        if (
          maxContentBytes &&
          Buffer.byteLength(source.content, 'utf8') > maxContentBytes
        )
          throw new KnowledgeEmbeddingError('CONTENT_LIMIT_EXCEEDED');
        const chunks = this.chunks(source, { maxChunkSize, overlap });
        if (maxChunks && chunks.length > maxChunks)
          throw new KnowledgeEmbeddingError('CONTENT_LIMIT_EXCEEDED');
        const generationId = randomUUID();
        await manager.query(
          `/* embeddings:prepare */ INSERT INTO app.knowledge_embedding_generations
        (id, knowledge_source_id, source_updated_at, source_hash, model_id, model_revision,
          tokenizer_revision, preprocessing_version, dimensions, max_input_tokens, chunking_version,
          chunking_runtime, max_chunk_size, overlap, expected_chunks)
        VALUES ($1,$2,$3::timestamptz,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
          [
            generationId,
            source.id,
            source.sourceRevision,
            knowledgeContentHash(source.content),
            LOCAL_E5_MODEL.modelId,
            LOCAL_E5_MODEL.revision,
            LOCAL_E5_MODEL.tokenizerRevision,
            LOCAL_E5_MODEL.preprocessingVersion,
            384,
            512,
            TEXT_CHUNKING_VERSION,
            chunkingRuntime,
            parsedOptions.data.maxChunkSize,
            parsedOptions.data.overlap,
            chunks.length,
          ],
        );
        this.checkAbort(signal);
        return {
          generationId,
          model: LOCAL_E5_MODEL,
          chunks,
          sourceHash: knowledgeContentHash(source.content),
        };
      }),
    );
  }

  /** All chunks are validated before the first INSERT. A failure rolls back the batch. */
  async publish(
    generationId: unknown,
    batch: unknown,
    signal?: AbortSignal,
  ): Promise<void> {
    const id = uuid.safeParse(generationId);
    if (!id.success || !Array.isArray(batch))
      throw new KnowledgeEmbeddingError('INVALID_INPUT');
    await this.safe(() =>
      this.dataSource.transaction(async (manager) => {
        this.checkAbort(signal);
        const { generation, source } = await this.lockGeneration(
          manager,
          id.data,
        );
        this.checkAbort(signal);
        if (
          generation.state !== 'preparing' ||
          source.deleted ||
          generation.sourceRevision !== source.sourceRevision ||
          generation.sourceHash !== knowledgeContentHash(source.content)
        ) {
          throw new KnowledgeEmbeddingError('STALE_GENERATION');
        }
        requireGenerationProfile(generation);
        const chunks = this.chunks(source, {
          maxChunkSize: generation.maxChunkSize,
          overlap: generation.overlap,
        });
        if (
          batch.length !== chunks.length ||
          chunks.length !== generation.expectedChunks
        ) {
          throw new KnowledgeEmbeddingError('INCOMPLETE_GENERATION');
        }
        const rows = chunks.map((chunk, index) => {
          const item = itemSchema.safeParse(batch[index]);
          if (!item.success) throw new KnowledgeEmbeddingError('INVALID_INPUT');
          if (
            Object.keys(chunk).some(
              (key) =>
                chunk[key as keyof typeof chunk] !==
                item.data.chunk[key as keyof typeof chunk],
            )
          ) {
            throw new KnowledgeEmbeddingError('INCOMPLETE_GENERATION');
          }
          requireModel(item.data.embedding.model);
          return {
            chunk,
            tokenCount: item.data.embedding.tokenCount,
            vector: storageVector(item.data.embedding.vector),
          };
        });
        for (const { chunk, tokenCount, vector } of rows) {
          this.checkAbort(signal);
          await manager.query(
            `/* embeddings:chunk */ INSERT INTO app.knowledge_embedding_chunks
          (generation_id, position, start_offset, end_offset, content, content_hash, token_count, embedding)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8::public.vector(384))`,
            [
              id.data,
              chunk.index,
              chunk.startOffset,
              chunk.endOffset,
              chunk.text,
              knowledgeContentHash(chunk.text),
              tokenCount,
              JSON.stringify(vector),
            ],
          );
        }
        // Serialize publishers on the source lock. The winner invalidates older candidates.
        this.checkAbort(signal);
        await manager.query(
          `/* embeddings:supersede */ UPDATE app.knowledge_embedding_generations
        SET state = 'invalidated' WHERE knowledge_source_id = $1 AND id <> $2 AND state IN ('preparing','published')`,
          [source.id, id.data],
        );
        await manager.query(
          `/* embeddings:publish */ UPDATE app.knowledge_embedding_generations
        SET state = 'published' WHERE id = $1 AND state = 'preparing'`,
          [id.data],
        );
        this.checkAbort(signal);
      }),
    );
  }

  async invalidate(generationId: unknown): Promise<void> {
    const id = uuid.safeParse(generationId);
    if (!id.success) throw new KnowledgeEmbeddingError('INVALID_INPUT');
    await this.safe(() =>
      this.dataSource.transaction(async (manager) => {
        await this.lockGeneration(manager, id.data);
        await manager.query(
          `/* embeddings:invalidate */ UPDATE app.knowledge_embedding_generations
        SET state = 'invalidated' WHERE id = $1 AND state IN ('preparing','published')`,
          [id.data],
        );
      }),
    );
  }

  async findPublished(knowledgeSourceId: unknown) {
    const id = uuid.safeParse(knowledgeSourceId);
    if (!id.success) throw new KnowledgeEmbeddingError('INVALID_INPUT');
    return this.safe(async () => {
      const raw: unknown = await this.dataSource.query(
        `/* embeddings:read */ SELECT
        generation_id AS "generationId", knowledge_source_id AS "knowledgeSourceId",
        source_revision AS "sourceRevision", source_hash AS "sourceHash",
        model_id AS "modelId", model_revision AS "modelRevision", tokenizer_revision AS "tokenizerRevision",
        preprocessing_version AS "preprocessingVersion", dimensions, max_input_tokens AS "maxInputTokens",
        chunking_version AS "chunkingVersion", chunking_runtime AS "chunkingRuntime",
        max_chunk_size AS "maxChunkSize", overlap, position AS index,
        start_offset AS "startOffset", end_offset AS "endOffset", content AS text,
        content_hash AS "contentHash", token_count AS "tokenCount", embedding::text AS embedding
        FROM app.published_knowledge_embeddings WHERE knowledge_source_id = $1 ORDER BY position`,
        [id.data],
      );
      const result = z
        .array(
          z.object({
            ...generationSchema.omit({
              id: true,
              expectedChunks: true,
              state: true,
            }).shape,
            generationId: uuid,
            index: z.int().min(0),
            startOffset: z.int().min(0),
            endOffset: z.int().min(1),
            text: z.string(),
            contentHash: hashSchema,
            tokenCount: z.int().min(1).max(512),
            embedding: z.string(),
          }),
        )
        .parse(raw);
      return result.map((row) => {
        requireGenerationProfile({
          ...row,
          id: row.generationId,
          state: 'published',
          expectedChunks: result.length,
        });
        if (
          row.contentHash !== knowledgeContentHash(row.text) ||
          row.endOffset - row.startOffset !== row.text.length
        ) {
          throw new KnowledgeEmbeddingError('PERSISTENCE_FAILED');
        }
        const { embedding, ...metadata } = row;
        return {
          ...metadata,
          vector: storageVector(JSON.parse(embedding) as unknown),
        };
      });
    });
  }

  private chunks(source: z.infer<typeof sourceSchema>, options: unknown) {
    try {
      return chunkKnowledgeText(
        { knowledgeSourceId: source.id, content: source.content },
        options,
      );
    } catch {
      throw new KnowledgeEmbeddingError('INVALID_INPUT');
    }
  }

  private checkAbort(signal?: AbortSignal): void {
    if (signal?.aborted) throw new KnowledgeEmbeddingError('ABORTED');
  }

  private async lockSource(manager: EntityManager, id: string) {
    const rows: unknown = await manager.query(
      `/* embeddings:source */ SELECT id, content,
      to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "sourceRevision",
      deleted_at IS NOT NULL AS deleted FROM app.knowledge_sources WHERE id = $1 FOR UPDATE`,
      [id],
    );
    const source = z.array(sourceSchema).parse(rows)[0];
    if (!source) throw new KnowledgeEmbeddingError('SOURCE_UNAVAILABLE');
    return source;
  }

  private async lockGeneration(manager: EntityManager, id: string) {
    // First lookup is not a lock; the source always precedes the generation lock.
    const rows: unknown = await manager.query(
      `/* embeddings:lookup */ SELECT knowledge_source_id AS "knowledgeSourceId"
      FROM app.knowledge_embedding_generations WHERE id = $1`,
      [id],
    );
    const lookup = z
      .array(z.object({ knowledgeSourceId: uuid }))
      .parse(rows)[0];
    if (!lookup) throw new KnowledgeEmbeddingError('GENERATION_UNAVAILABLE');
    const source = await this.lockSource(manager, lookup.knowledgeSourceId);
    const locked: unknown = await manager.query(
      `/* embeddings:generation */ SELECT ${generationColumns}
      FROM app.knowledge_embedding_generations WHERE id = $1 FOR UPDATE`,
      [id],
    );
    const generation = z.array(generationSchema).parse(locked)[0];
    if (!generation || generation.knowledgeSourceId !== source.id)
      throw new KnowledgeEmbeddingError('GENERATION_UNAVAILABLE');
    return { generation, source };
  }

  private async safe<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof KnowledgeEmbeddingError) throw error;
      throw new KnowledgeEmbeddingError('PERSISTENCE_FAILED');
    }
  }
}
