import { describe, expect, it, vi } from 'vitest';
import {
  analyzeChunks,
  paragraphSpans,
  quantile,
  digest,
} from './chunking-evaluation.js';
import { CHUNKING_EVALUATION_FIXTURES } from './chunking-evaluation.fixtures.js';
vi.mock('onnxruntime-node', () => {
  throw new Error('Native inference forbidden in evaluation.');
});
const id = '10000000-0000-4000-8000-000000000001';
const chunks = (text: string, ranges: [number, number][]) =>
  ranges.map(([startOffset, endOffset], index) => ({
    knowledgeSourceId: id,
    index,
    startOffset,
    endOffset,
    text: text.slice(startOffset, endOffset),
  }));
describe('7.12D evaluation metrics, independent of chunking implementation', () => {
  it('counts unique cuts and overlap while reconstructing literal coverage', () => {
    const text = 'Um texto. Outro.';
    const metrics = analyzeChunks(
      text,
      chunks(text, [
        [0, 9],
        [3, text.length],
      ]),
      256,
      6,
    );
    expect(metrics).toMatchObject({
      integrityValid: true,
      coverageLiteral: true,
      wordCuts: 0,
      sentenceCuts: 1,
      paragraphCuts: 2,
      overlapGraphemes: 6,
      duplicateRanges: 0,
    });
  });
  it('keeps repeated text at different intervals distinct from duplicated ranges', () => {
    const metrics = analyzeChunks(
      'xxxx',
      chunks('xxxx', [
        [0, 2],
        [2, 4],
      ]),
      2,
      0,
    );
    expect(metrics).toMatchObject({
      integrityValid: true,
      repeatedTextChunks: 1,
      duplicateRanges: 0,
      overlapGraphemes: 0,
      wordCuts: 1,
    });
    expect(
      analyzeChunks(
        'xxxx',
        chunks('xxxx', [
          [0, 4],
          [0, 4],
        ]),
        4,
        4,
      ),
    ).toMatchObject({ integrityValid: false, duplicateRanges: 1 });
  });
  it('detects invalid UTF-16 cuts, missing coverage and modified slices', () => {
    const text = '🙂a\u0301Z';
    expect(
      analyzeChunks(
        text,
        chunks(text, [
          [0, 1],
          [1, text.length],
        ]),
        3,
        0,
      ).integrityValid,
    ).toBe(false);
    expect(
      analyzeChunks(
        text,
        chunks(text, [
          [0, 2],
          [4, text.length],
        ]),
        3,
        0,
      ).coverageLiteral,
    ).toBe(false);
    const altered = chunks(text, [[0, text.length]]);
    altered[0]!.text = 'changed';
    expect(analyzeChunks(text, altered, 3, 0).violations).toContain(
      'literal-slice',
    );
  });
  it('does not mistake one CRLF for an empty-line paragraph separator', () => {
    expect(paragraphSpans('A.\r\nB.')).toEqual([[0, 6]]);
    expect(paragraphSpans('A.\r\n\r\nB.')).toEqual([
      [0, 2],
      [6, 8],
    ]);
    expect(paragraphSpans('A.\u2029B.')).toEqual([
      [0, 2],
      [3, 5],
    ]);
  });
  it('computes medians/quartiles without mutating samples', () => {
    const values = Object.freeze([4, 1, 3, 5, 2]);
    expect(quantile(values, 0.5)).toBe(3);
    expect(quantile(values, 0.25)).toBe(2);
    expect(quantile(values, 0.75)).toBe(4);
  });
  it('keeps a fixed diversified corpus and isolates stress cases from the primary aggregate', () => {
    expect(CHUNKING_EVALUATION_FIXTURES).toHaveLength(38);
    const primary = CHUNKING_EVALUATION_FIXTURES.filter(
      (f) => f.cohort === 'primary',
    );
    expect(primary).toHaveLength(30);
    expect(new Set(primary.map((f) => f.category)).size).toBe(9);
    expect(primary.filter((f) => f.strict)).toHaveLength(6);
    expect(new Set(CHUNKING_EVALUATION_FIXTURES.map((f) => f.id)).size).toBe(
      38,
    );
    expect(
      CHUNKING_EVALUATION_FIXTURES.every((f) => f.content.trim() && f.features),
    ).toBe(true);
    expect(digest(primary[0]!.content)).toMatch(/^[0-9a-f]{64}$/u);
  });
});
