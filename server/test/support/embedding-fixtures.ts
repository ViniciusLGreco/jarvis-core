import { createHash } from 'node:crypto';
import { vi } from 'vitest';
import {
  parseEmbeddingModel,
  type EmbeddingModel,
  type EmbeddingProvider,
  type ExactEmbeddingTokenizer,
  type PreparedEmbeddingInput,
} from '../../src/knowledge/embedding-contract.js';

/** Test-only closed vocabulary. These are NOT E5 tokens or character estimates. */
export function embeddingFixture(
  vocabulary: ReadonlyMap<string, readonly number[]>,
  overrides: Partial<EmbeddingModel> = {},
) {
  const model = parseEmbeddingModel({
    modelId: 'fixture/closed-vocabulary',
    revision: 'fixture-model-v1',
    tokenizerRevision: 'fixture-tokenizer-v1',
    preprocessingVersion: 'fixture-v1',
    dimensions: 3,
    maxInputTokens: 8,
    documentPrefix: 'passage: ',
    queryPrefix: 'query: ',
    ...overrides,
  });
  const tokenizer = {
    modelId: model.modelId,
    revision: model.tokenizerRevision,
    counting: 'exact' as const,
    encode: vi.fn<ExactEmbeddingTokenizer['encode']>(async (text) => {
      const tokenIds = vocabulary.get(text);
      if (!tokenIds) throw new Error('Unknown synthetic fixture.');
      return { tokenIds: [...tokenIds], truncated: false };
    }),
  };
  const provider = {
    model,
    embed: vi.fn<EmbeddingProvider['embed']>(
      async (input: PreparedEmbeddingInput) => {
        const digest = createHash('sha256')
          .update(JSON.stringify([model, input.kind, input.tokenIds]))
          .digest();
        return Array.from(
          { length: model.dimensions },
          (_, index) => (digest[index % digest.length] + 1) / 256,
        );
      },
    ),
  };
  return { model, tokenizer, provider };
}
