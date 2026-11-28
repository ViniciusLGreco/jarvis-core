import { z } from 'zod';

const identifier = z
  .string()
  .min(1)
  .refine((value) => value.trim() === value);
const modelSchema = z.strictObject({
  modelId: identifier,
  revision: identifier,
  tokenizerRevision: identifier,
  preprocessingVersion: identifier,
  dimensions: z.int().min(1),
  maxInputTokens: z.int().min(1),
  documentPrefix: z.string(),
  queryPrefix: z.string(),
});

export type EmbeddingModel = Readonly<z.infer<typeof modelSchema>>;
export type EmbeddingKind = 'document' | 'query';

export type EmbeddingErrorCode =
  | 'INVALID_MODEL'
  | 'INVALID_INPUT'
  | 'INVALID_OPTIONS'
  | 'TOKENIZER_UNAVAILABLE'
  | 'TOKENIZER_MISMATCH'
  | 'TOKENIZER_FAILED'
  | 'INVALID_TOKENIZATION'
  | 'TOKEN_LIMIT_EXCEEDED'
  | 'PROVIDER_FAILED'
  | 'INVALID_VECTOR'
  | 'ABORTED'
  | 'TIMEOUT';

/** Fixed diagnostics only: never retain adapter errors, text or token IDs. */
export class EmbeddingError extends Error {
  constructor(readonly code: EmbeddingErrorCode) {
    super(`Embedding operation failed: ${code}.`);
    this.name = 'EmbeddingError';
  }
}

export interface ExactEmbeddingTokenizer {
  readonly modelId: string;
  readonly revision: string;
  readonly counting: 'exact';
  /** Return { tokenIds: number[], truncated: false }, including special tokens. */
  encode(
    text: string,
    options: {
      addSpecialTokens: true;
      truncation: false;
      padding: false;
      signal?: AbortSignal;
    },
  ): Promise<unknown>;
}

export interface PreparedEmbeddingInput {
  readonly model: EmbeddingModel;
  readonly kind: EmbeddingKind;
  /** Already prefixed. Providers must consume tokenIds without retokenizing. */
  readonly text: string;
  readonly tokenIds: readonly number[];
  readonly tokenCount: number;
}

export interface EmbeddingProvider {
  readonly model: EmbeddingModel;
  /** One input/vector per call. No implicit truncation, retry or batch. */
  embed(
    input: PreparedEmbeddingInput,
    options: { signal: AbortSignal },
  ): Promise<unknown>;
}

export function parseEmbeddingModel(input: unknown): EmbeddingModel {
  const result = modelSchema.safeParse(input);
  if (!result.success) throw new EmbeddingError('INVALID_MODEL');
  return Object.freeze(result.data);
}

/** Configuration profile only; revision must identify the chosen artifacts. */
export function multilingualE5SmallProfile(revision: string): EmbeddingModel {
  return parseEmbeddingModel({
    modelId: 'intfloat/multilingual-e5-small',
    revision,
    tokenizerRevision: revision,
    preprocessingVersion: 'e5-prefix-mean-pooling-l2-v1',
    dimensions: 384,
    maxInputTokens: 512,
    documentPrefix: 'passage: ',
    queryPrefix: 'query: ',
  });
}

export function validateEmbeddingVector(
  input: unknown,
  dimensions: number,
): readonly number[] {
  if (!Number.isSafeInteger(dimensions) || dimensions < 1) {
    throw new EmbeddingError('INVALID_MODEL');
  }
  const result = z
    .array(z.number().finite())
    .length(dimensions)
    .refine((values) => values.some((value) => value !== 0))
    .safeParse(input);
  if (!result.success) throw new EmbeddingError('INVALID_VECTOR');
  return Object.freeze(result.data);
}
