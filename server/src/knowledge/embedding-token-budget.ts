import { z } from 'zod';
import {
  EmbeddingError,
  parseEmbeddingModel,
  type EmbeddingModel,
  type ExactEmbeddingTokenizer,
  type PreparedEmbeddingInput,
} from './embedding-contract.js';

const inputSchema = z.strictObject({
  kind: z.enum(['document', 'query']),
  text: z
    .string()
    .refine((value) => value.trim().length > 0)
    .refine(
      (value) => !value.includes('\0') && !/[\uD800-\uDFFF]/u.test(value),
    ),
});
const tokenizationSchema = z.strictObject({
  tokenIds: z.array(z.int().min(0)).min(1),
  truncated: z.literal(false),
});

/** No character estimates: only IDs from the matching exact tokenizer count. */
export async function prepareEmbeddingInput(
  model: EmbeddingModel,
  tokenizer: ExactEmbeddingTokenizer | undefined,
  input: unknown,
  signal?: AbortSignal,
): Promise<PreparedEmbeddingInput> {
  const checkedModel = parseEmbeddingModel(model);
  const request = inputSchema.safeParse(input);
  if (!request.success) throw new EmbeddingError('INVALID_INPUT');
  if (signal?.aborted) throw new EmbeddingError('ABORTED');
  if (!tokenizer) throw new EmbeddingError('TOKENIZER_UNAVAILABLE');
  if (
    tokenizer.counting !== 'exact' ||
    tokenizer.modelId !== checkedModel.modelId ||
    tokenizer.revision !== checkedModel.tokenizerRevision
  ) {
    throw new EmbeddingError('TOKENIZER_MISMATCH');
  }

  const { kind, text } = request.data;
  const prefix =
    kind === 'document'
      ? checkedModel.documentPrefix
      : checkedModel.queryPrefix;
  const preparedText = prefix + text;
  let encoded: unknown;
  try {
    encoded = await tokenizer.encode(preparedText, {
      addSpecialTokens: true,
      truncation: false,
      padding: false,
      signal,
    });
  } catch {
    throw new EmbeddingError(signal?.aborted ? 'ABORTED' : 'TOKENIZER_FAILED');
  }
  if (signal?.aborted) throw new EmbeddingError('ABORTED');
  const tokens = tokenizationSchema.safeParse(encoded);
  if (!tokens.success) throw new EmbeddingError('INVALID_TOKENIZATION');
  if (tokens.data.tokenIds.length > checkedModel.maxInputTokens) {
    throw new EmbeddingError('TOKEN_LIMIT_EXCEEDED');
  }

  return Object.freeze({
    model: checkedModel,
    kind,
    text: preparedText,
    tokenIds: Object.freeze(tokens.data.tokenIds),
    tokenCount: tokens.data.tokenIds.length,
  });
}
