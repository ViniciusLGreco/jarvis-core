import { expect } from 'vitest';
import type { KnowledgeTextChunk } from '../src/knowledge/text-chunker.js';

export const prototypeSource = (content: string) => ({
  knowledgeSourceId: '10000000-0000-4000-8000-000000000001',
  content,
});
export function verifyLiteralChunks(
  content: string,
  chunks: KnowledgeTextChunk[],
  size: number,
  overlap: number,
) {
  const offsets = [
    ...new Intl.Segmenter('pt', { granularity: 'grapheme' }).segment(content),
  ].map((s) => s.index);
  offsets.push(content.length);
  const positions = new Map(offsets.map((offset, index) => [offset, index]));
  let covered = 0,
    start = -1,
    rebuilt = '';
  for (const [index, chunk] of chunks.entries()) {
    expect(chunk.index).toBe(index);
    expect(chunk.knowledgeSourceId).toBe(prototypeSource('').knowledgeSourceId);
    expect(chunk.text).toBe(content.slice(chunk.startOffset, chunk.endOffset));
    expect(chunk.text.length).toBe(chunk.endOffset - chunk.startOffset);
    expect(chunk.text.trim().length).toBeGreaterThan(0);
    expect(/[\uD800-\uDFFF]/u.test(chunk.text)).toBe(false);
    expect(
      positions.has(chunk.startOffset) && positions.has(chunk.endOffset),
    ).toBe(true);
    expect(
      positions.get(chunk.endOffset)! - positions.get(chunk.startOffset)!,
    ).toBeLessThanOrEqual(size);
    expect(chunk.startOffset).toBeGreaterThan(start);
    expect(chunk.startOffset).toBeLessThanOrEqual(covered);
    expect(chunk.endOffset).toBeGreaterThan(covered);
    expect(
      positions.get(covered)! - positions.get(chunk.startOffset)!,
    ).toBeLessThanOrEqual(overlap);
    rebuilt += chunk.text.slice(covered - chunk.startOffset);
    start = chunk.startOffset;
    covered = chunk.endOffset;
  }
  expect(chunks[0]!.startOffset).toBe(0);
  expect(covered).toBe(content.length);
  expect(rebuilt).toBe(content);
}
