import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import {
  parseEmbeddingModel,
  validateEmbeddingVector,
} from './embedding-contract.js';
import { KNOWLEDGE_SOURCE_TYPES } from './entities/knowledge-source.entity.js';
import { LOCAL_E5_MODEL } from './local-e5-profile.js';
import { TEXT_CHUNKING_VERSION } from './text-chunker.js';

const querySchema = z.strictObject({
  model: z.unknown(),
  kind: z.literal('query'),
  tokenCount: z.int().min(1).max(512),
  vector: z.unknown(),
});
const optionsSchema = z.strictObject({
  limit: z.int().min(1).max(20).default(10),
  sourceType: z.enum(KNOWLEDGE_SOURCE_TYPES).optional(),
});
const matchSchema = z
  .strictObject({
    knowledgeSourceId: z.uuid(),
    generationId: z.uuid(),
    sourceType: z.enum(KNOWLEDGE_SOURCE_TYPES),
    sourceTitle: z
      .string()
      .min(1)
      .max(200)
      .refine((title) => title.trim().length > 0)
      .optional(),
    index: z.int().min(0),
    startOffset: z.int().min(0),
    endOffset: z.int().min(1),
    text: z.string().refine((text) => text.trim().length > 0),
    similarity: z.number().finite().min(-1).max(1),
  })
  .refine((row) => row.endOffset - row.startOffset === row.text.length);

export type SemanticKnowledgeMatch = z.infer<typeof matchSchema>;
const publishedSourceSchema = z.strictObject({
  knowledgeSourceId: z.uuid().transform((id) => id.toLowerCase()),
  generationId: z.uuid().transform((id) => id.toLowerCase()),
});
export type PublishedSource = z.infer<typeof publishedSourceSchema>;
export type SemanticSearchErrorCode =
  | 'INVALID_QUERY'
  | 'INVALID_OPTIONS'
  | 'INCOMPATIBLE_MODEL'
  | 'INVALID_VECTOR'
  | 'DATABASE_FAILED';

/** Fixed diagnostics only; never retain driver errors, inputs or native causes. */
export class SemanticSearchError extends Error {
  constructor(readonly code: SemanticSearchErrorCode) {
    super(`Semantic search failed: ${code}.`);
    this.name = 'SemanticSearchError';
  }
}

/** Internal, exact retrieval only. Construction never loads a model or queries DB. */
@Injectable()
export class KnowledgeSemanticSearchService {
  constructor(private readonly dataSource: DataSource) {}

  /** Metadata only; same revision/hash and publication rules as the published view. */
  async checkPublishedReferences(
    references: unknown,
  ): Promise<PublishedSource[]> {
    const parsed = z
      .array(publishedSourceSchema)
      .max(400)
      .safeParse(references);
    if (!parsed.success) throw new SemanticSearchError('INVALID_QUERY');
    const key = (item: PublishedSource) =>
      `${item.knowledgeSourceId}/${item.generationId}`;
    const requested = new Map(parsed.data.map((item) => [key(item), item]));
    if (!requested.size) return [];
    const pairs = [...requested.values()];
    try {
      const raw: unknown = await this.dataSource.query(
        `SELECT g.knowledge_source_id AS "knowledgeSourceId", g.id AS "generationId"
        FROM unnest($1::uuid[], $2::uuid[]) AS requested(source_id, generation_id)
        JOIN app.knowledge_embedding_generations g
          ON g.knowledge_source_id = requested.source_id AND g.id = requested.generation_id
        JOIN app.knowledge_sources s ON s.id = g.knowledge_source_id
        WHERE g.state = 'published' AND s.deleted_at IS NULL
          AND s.updated_at = g.source_updated_at
          AND g.source_hash = pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(s.content, 'UTF8')), 'hex')`,
        [
          pairs.map((item) => item.knowledgeSourceId),
          pairs.map((item) => item.generationId),
        ],
      );
      const valid = z.array(publishedSourceSchema).max(pairs.length).parse(raw);
      if (
        new Set(valid.map(key)).size !== valid.length ||
        valid.some((item) => !requested.has(key(item)))
      )
        throw new Error();
      return valid;
    } catch {
      throw new SemanticSearchError('DATABASE_FAILED');
    }
  }

  /** Accepts the existing EmbeddingClient.embedQuery result, including provenance. */
  async search(
    query: unknown,
    options: unknown = {},
  ): Promise<SemanticKnowledgeMatch[]> {
    const parsed = querySchema.safeParse(query);
    if (!parsed.success) throw new SemanticSearchError('INVALID_QUERY');
    const settings = optionsSchema.safeParse(options);
    if (!settings.success) throw new SemanticSearchError('INVALID_OPTIONS');
    try {
      const model = parseEmbeddingModel(parsed.data.model);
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
      throw new SemanticSearchError('INCOMPATIBLE_MODEL');
    }

    let vector: readonly number[];
    try {
      // Match pgvector float32 storage. Validate, never normalize or retokenize.
      vector = validateEmbeddingVector(
        Array.from(
          Float32Array.from(validateEmbeddingVector(parsed.data.vector, 384)),
        ),
        384,
      );
      if (Math.abs(Math.hypot(...vector) - 1) >= 0.00001) throw new Error();
    } catch {
      throw new SemanticSearchError('INVALID_VECTOR');
    }

    try {
      const rows: unknown = await this.dataSource.query(
        `SELECT
        p.knowledge_source_id AS "knowledgeSourceId", p.generation_id AS "generationId",
        s.source_type AS "sourceType", s.title AS "sourceTitle", p.position AS index,
        p.start_offset AS "startOffset", p.end_offset AS "endOffset", p.content AS text,
        1 - (p.embedding OPERATOR(public.<=>) $1::public.vector(384)) AS similarity
        FROM app.published_knowledge_embeddings p
        JOIN app.knowledge_sources s ON s.id = p.knowledge_source_id AND s.deleted_at IS NULL
        WHERE p.model_id = $2 AND p.model_revision = $3 AND p.tokenizer_revision = $4
          AND p.preprocessing_version = $5 AND p.dimensions = $6 AND p.max_input_tokens = $7
          AND p.chunking_version = $8 AND p.chunking_runtime = $9
          AND ($10::text IS NULL OR s.source_type = $10::text)
        ORDER BY similarity DESC, p.knowledge_source_id ASC, p.position ASC, p.generation_id ASC
        LIMIT $11`,
        [
          JSON.stringify(vector),
          LOCAL_E5_MODEL.modelId,
          LOCAL_E5_MODEL.revision,
          LOCAL_E5_MODEL.tokenizerRevision,
          LOCAL_E5_MODEL.preprocessingVersion,
          LOCAL_E5_MODEL.dimensions,
          LOCAL_E5_MODEL.maxInputTokens,
          TEXT_CHUNKING_VERSION,
          `icu-${process.versions.icu}/unicode-${process.versions.unicode}`,
          settings.data.sourceType ?? null,
          settings.data.limit,
        ],
      );
      return z.array(matchSchema).max(settings.data.limit).parse(rows);
    } catch {
      throw new SemanticSearchError('DATABASE_FAILED');
    }
  }
}
