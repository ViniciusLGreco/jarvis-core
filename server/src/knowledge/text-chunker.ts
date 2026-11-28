import { z } from 'zod';

export const TEXT_CHUNKING_VERSION = 'grapheme-window-v1';

const sourceSchema = z.strictObject({
  knowledgeSourceId: z.uuid(),
  content: z
    .string()
    .refine((value) => value.trim().length > 0)
    // Reject NUL and unpaired surrogates without replacing original characters.
    .refine(
      (value) => !value.includes('\0') && !/[\uD800-\uDFFF]/u.test(value),
    ),
});

const optionsSchema = z
  .strictObject({
    maxChunkSize: z.int().min(1).default(1_000),
    overlap: z.int().min(0).default(150),
  })
  .refine((value) => value.overlap < value.maxChunkSize);

export interface KnowledgeTextChunk {
  knowledgeSourceId: string;
  index: number;
  text: string;
  /** UTF-16 offsets into the original content; endOffset is exclusive. */
  startOffset: number;
  endOffset: number;
}

/**
 * Pure, lossless windows measured in graphemes, not bytes or model tokens.
 * Preserves original whitespace and Unicode; does not normalize or trim.
 * Throws a fixed error on invalid input or a whitespace-only window, returning
 * no partial result. No database, Nest registration, filesystem or model access.
 */
export function chunkKnowledgeText(
  source: unknown,
  options: unknown = {},
): KnowledgeTextChunk[] {
  const parsedSource = sourceSchema.safeParse(source);
  const parsedOptions = optionsSchema.safeParse(options);
  if (!parsedSource.success || !parsedOptions.success) {
    throw new TypeError('Invalid text chunking input or options.');
  }

  const { knowledgeSourceId, content } = parsedSource.data;
  const { maxChunkSize, overlap } = parsedOptions.data;
  const segmenter = new Intl.Segmenter('pt', { granularity: 'grapheme' });
  const boundaries = Array.from(
    segmenter.segment(content),
    ({ index }) => index,
  );
  boundaries.push(content.length);
  const graphemeCount = boundaries.length - 1;
  const chunks: KnowledgeTextChunk[] = [];

  for (let start = 0; start < graphemeCount; start += maxChunkSize - overlap) {
    const end = Math.min(start + maxChunkSize, graphemeCount);
    const startOffset = boundaries[start];
    const endOffset = boundaries[end];
    const text = content.slice(startOffset, endOffset);
    if (text.trim().length === 0) {
      throw new TypeError(
        'Text chunking would produce a whitespace-only chunk.',
      );
    }
    chunks.push({
      knowledgeSourceId,
      index: chunks.length,
      text,
      startOffset,
      endOffset,
    });
    // Do not produce another window containing only the previous overlap.
    if (end === graphemeCount) break;
  }

  return chunks;
}
