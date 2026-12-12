import { describe, expect, it } from 'vitest';
import {
  chunkKnowledgeText,
  TEXT_CHUNKING_VERSION,
  type KnowledgeTextChunk,
} from '../src/knowledge/text-chunker.js';
import {
  chunkLinguisticText,
  LINGUISTIC_CHUNKING_PROTOTYPE_VERSION,
} from './linguistic-chunker.js';
import { LINGUISTIC_COMPARISON_FIXTURES } from './linguistic-chunker.fixtures.js';

const id = '10000000-0000-4000-8000-000000000001';
const source = (content: string) => ({ knowledgeSourceId: id, content });
const graphemes = (text: string) => [
  ...new Intl.Segmenter('pt', { granularity: 'grapheme' }).segment(text),
];
function verify(
  content: string,
  chunks: KnowledgeTextChunk[],
  maxChunkSize: number,
  maxOverlap: number,
) {
  const segments = graphemes(content);
  const boundaries = new Map(
    segments.map((segment, index) => [segment.index, index] as const),
  );
  boundaries.set(content.length, segments.length);
  let covered = 0,
    reconstructed = '';
  const intervals = new Set<string>();
  for (const [index, chunk] of chunks.entries()) {
    expect(chunk.index).toBe(index);
    expect(chunk.knowledgeSourceId).toBe(id);
    expect(chunk.text).toBe(content.slice(chunk.startOffset, chunk.endOffset));
    expect(chunk.text.length).toBe(chunk.endOffset - chunk.startOffset);
    expect(chunk.text.trim().length).toBeGreaterThan(0);
    expect(/[\uD800-\uDFFF]/u.test(chunk.text)).toBe(false);
    expect(boundaries.has(chunk.startOffset)).toBe(true);
    expect(boundaries.has(chunk.endOffset)).toBe(true);
    expect(
      boundaries.get(chunk.endOffset)! - boundaries.get(chunk.startOffset)!,
    ).toBeLessThanOrEqual(maxChunkSize);
    expect(chunk.startOffset).toBeLessThanOrEqual(covered);
    expect(chunk.endOffset).toBeGreaterThan(covered);
    if (index === 0) expect(chunk.startOffset).toBe(0);
    else {
      expect(chunk.startOffset).toBeGreaterThan(chunks[index - 1]!.startOffset);
      expect(
        boundaries.get(covered)! - boundaries.get(chunk.startOffset)!,
      ).toBeLessThanOrEqual(maxOverlap);
    }
    const key = `${chunk.startOffset}:${chunk.endOffset}`;
    expect(intervals.has(key)).toBe(false);
    intervals.add(key);
    reconstructed += chunk.text.slice(covered - chunk.startOffset);
    covered = chunk.endOffset;
  }
  expect(covered).toBe(content.length);
  expect(reconstructed).toBe(content);
}

function insideWordCuts(content: string, chunks: KnowledgeTextChunk[]): number {
  const words = [
    ...new Intl.Segmenter('pt', { granularity: 'word' }).segment(content),
  ].filter((segment) => segment.isWordLike);
  return chunks
    .flatMap((chunk) => [chunk.startOffset, chunk.endOffset])
    .filter((offset) =>
      words.some(
        (word) =>
          word.index < offset && offset < word.index + word.segment.length,
      ),
    ).length;
}

function insideSentenceCuts(
  content: string,
  chunks: KnowledgeTextChunk[],
): number {
  const boundaries = new Set(
    [
      ...new Intl.Segmenter('pt', { granularity: 'sentence' }).segment(content),
    ].flatMap((sentence) => [
      sentence.index,
      sentence.index + sentence.segment.length,
    ]),
  );
  const cuts = new Set(
    chunks.flatMap((chunk) => [chunk.startOffset, chunk.endOffset]),
  );
  return [...cuts].filter(
    (offset) =>
      offset > 0 && offset < content.length && !boundaries.has(offset),
  ).length;
}

describe('isolated linguistic chunking prototype (no model, database or application imports)', () => {
  it('keeps a short source literal and returns an explicitly experimental profile', () => {
    const content = '  Ação e coração. 😀\r\n';
    const result = chunkLinguisticText(source(content));
    expect(result.profile).toEqual({
      version: 'linguistic-boundaries-prototype-v2',
      locale: 'pt',
      unit: 'graphemes',
      overlapPolicy: 'at-most-complete-units',
      runtime: `icu-${process.versions.icu}/unicode-${process.versions.unicode}`,
      maxChunkSize: 256,
      maxOverlap: 32,
    });
    expect(result.chunks).toEqual([
      {
        knowledgeSourceId: id,
        index: 0,
        startOffset: 0,
        endOffset: content.length,
        text: content,
      },
    ]);
    expect(Array.isArray(result)).toBe(false);
  });
  it('prefers a complete paragraph before a later sentence that also fits', () => {
    const content = 'Um parágrafo.\n\nOutra frase. Mais texto depois.';
    const result = chunkLinguisticText(source(content), {
      maxChunkSize: 30,
      maxOverlap: 0,
    });
    expect(result.chunks[0]!.text).toBe('Um parágrafo.\n\n');
    verify(content, result.chunks, 30, 0);
  });
  it('packs complete sentences when no paragraph boundary fits', () => {
    const content = 'Primeira frase. Segunda frase. Terceira frase.';
    const result = chunkLinguisticText(source(content), {
      maxChunkSize: 32,
      maxOverlap: 0,
    });
    expect(result.chunks.map((chunk) => chunk.text)).toEqual([
      'Primeira frase. Segunda frase. ',
      'Terceira frase.',
    ]);
    verify(content, result.chunks, 32, 0);
  });
  it('recognizes CRLF as one line break and preserves headings/list line boundaries', () => {
    const content =
      '# Título\r\n- primeiro item com vários termos sem pontuação\r\n- segundo item\r\n';
    const result = chunkLinguisticText(source(content), {
      maxChunkSize: 30,
      maxOverlap: 5,
    });
    expect(result.chunks[0]!.text).toBe('# Título\r\n');
    verify(content, result.chunks, 30, 5);
  });
  it.each(['\n\n', '\r\n \t\r\n', '\r\r', '\u2028\u2028', '\u2029'])(
    'preserves a paragraph separator exactly: %j',
    (separator) => {
      const content =
        'Primeiro texto.' +
        separator +
        'Outro assunto maior que o limite disponível.';
      const result = chunkLinguisticText(source(content), {
        maxChunkSize: 28,
        maxOverlap: 0,
      });
      expect(result.chunks[0]!.text).toBe('Primeiro texto.' + separator);
      verify(content, result.chunks, 28, 0);
    },
  );
  it('uses complete words for a sentence longer than the size cap', () => {
    const content =
      'componentes padrões documentação acessibilidade reutilização decisões '.repeat(
        8,
      );
    const result = chunkLinguisticText(source(content), {
      maxChunkSize: 40,
      maxOverlap: 8,
    });
    expect(insideWordCuts(content, result.chunks)).toBe(0);
    verify(content, result.chunks, 40, 8);
  });
  it('falls back deterministically for a token longer than the limit with zero forced overlap', () => {
    const content = 'x'.repeat(14);
    const result = chunkLinguisticText(source(content), {
      maxChunkSize: 5,
      maxOverlap: 3,
    });
    expect(
      result.chunks.map(({ startOffset, endOffset, text }) => [
        startOffset,
        endOffset,
        text,
      ]),
    ).toEqual([
      [0, 5, 'xxxxx'],
      [5, 10, 'xxxxx'],
      [10, 14, 'xxxx'],
    ]);
    // Equal content at different offsets is legitimate, never deduplicated by text.
    verify(content, result.chunks, 5, 3);
  });
  it('shares complete sentence suffixes when they fit the overlap cap, without an overlap-only tail', () => {
    const content = 'Aaa. Bbb. Ccc. Ddd. Eee.';
    const result = chunkLinguisticText(source(content), {
      maxChunkSize: 15,
      maxOverlap: 5,
    });
    expect(result.chunks.map((chunk) => chunk.text)).toEqual([
      'Aaa. Bbb. Ccc. ',
      'Ccc. Ddd. Eee.',
    ]);
    expect(result.chunks[1]!.startOffset).toBe(10);
    verify(content, result.chunks, 15, 5);
  });
  it('does not start a partial sentence merely to use the overlap allowance', () => {
    const content = 'Primeira frase. Segunda frase. Terceira frase.';
    const result = chunkLinguisticText(source(content), {
      maxChunkSize: 32,
      maxOverlap: 6,
    });
    expect(result.chunks.map((chunk) => chunk.text)).toEqual([
      'Primeira frase. Segunda frase. ',
      'Terceira frase.',
    ]);
    expect(result.chunks[1]!.startOffset).toBe(result.chunks[0]!.endOffset);
    verify(content, result.chunks, 32, 6);
  });
  it('can overlap a complete paragraph when its full suffix fits the cap', () => {
    const content = 'Aa\n\nBb\n\nCc\n\nDd\n\nEe';
    const result = chunkLinguisticText(source(content), {
      maxChunkSize: 12,
      maxOverlap: 4,
    });
    expect(result.chunks.map((chunk) => chunk.text)).toEqual([
      'Aa\n\nBb\n\nCc\n\n',
      'Cc\n\nDd\n\nEe',
    ]);
    verify(content, result.chunks, 12, 4);
  });
  it.each(['ação e ciência. ', 'ação e ciência. '.normalize('NFD')])(
    'preserves original normalization and offsets: %j',
    (text) => {
      const content = (text + '😀 👩🏽‍💻 🇧🇷\r\n\r\n').repeat(5);
      const result = chunkLinguisticText(source(content), {
        maxChunkSize: 24,
        maxOverlap: 6,
      });
      verify(content, result.chunks, 24, 6);
      expect(
        result.chunks.some(
          (chunk) => chunk.text.length > graphemes(chunk.text).length,
        ),
      ).toBe(true);
    },
  );
  it('never splits CRLF, surrogate pairs, joined emoji or combining marks in fallback', () => {
    const content = 'a\u0301🙂👩🏽‍💻🇧🇷\r\nZ'.repeat(4);
    const result = chunkLinguisticText(source(content), {
      maxChunkSize: 2,
      maxOverlap: 1,
    });
    verify(content, result.chunks, 2, 1);
  });
  it('preserves leading/trailing whitespace, tabs and separators without normalizing them', () => {
    const content = '  Um\r\nDois\n\nTrês\tquatro.  ';
    verify(
      content,
      chunkLinguisticText(source(content), { maxChunkSize: 18, maxOverlap: 4 })
        .chunks,
      18,
      4,
    );
  });
  it('carries separators to the cap when it avoids a stranded whitespace window', () => {
    const content = 'a        b';
    const result = chunkLinguisticText(source(content), {
      maxChunkSize: 6,
      maxOverlap: 0,
    });
    expect(result.chunks.map((chunk) => chunk.text)).toEqual([
      'a     ',
      '   b',
    ]);
    verify(content, result.chunks, 6, 0);
  });
  it.each(['  abc', 'a b', 'a' + ' '.repeat(8) + 'b', 'abc' + ' '.repeat(10)])(
    'fails the whole operation if a mandatory whitespace-only window cannot be represented: %j',
    (content) => {
      expect(() =>
        chunkLinguisticText(source(content), {
          maxChunkSize: 1,
          maxOverlap: 0,
        }),
      ).toThrow('Linguistic chunking cannot cover a whitespace-only window.');
    },
  );
  it('makes forward progress at all small size/overlap combinations', () => {
    const content = 'ação🙂a\u0301👩🏽‍💻🇧🇷Z'.repeat(7);
    for (let maxChunkSize = 1; maxChunkSize <= 14; maxChunkSize++) {
      for (let maxOverlap = 0; maxOverlap < maxChunkSize; maxOverlap++) {
        verify(
          content,
          chunkLinguisticText(source(content), { maxChunkSize, maxOverlap })
            .chunks,
          maxChunkSize,
          maxOverlap,
        );
      }
    }
  });
  it('is deterministic without mutating inputs or sharing mutable output arrays', () => {
    const input = Object.freeze(source('Ação e ciência. '.repeat(40)));
    const options = Object.freeze({ maxChunkSize: 32, maxOverlap: 8 });
    const original = chunkLinguisticText(input, options);
    expect(chunkLinguisticText(input, options)).toEqual(original);
    const changed = chunkLinguisticText(input, options);
    changed.chunks[0]!.text = 'changed';
    changed.profile.maxOverlap = 0;
    expect(chunkLinguisticText(input, options)).toEqual(original);
  });
  it.each([
    '',
    ' \r\n\t',
    '\u00a0',
    '\0',
    'a\0b',
    '\ud800',
    '\udc00',
    'a\ud800b',
  ])('rejects invalid source content without echoing data: %#', (content) => {
    expect(() => chunkLinguisticText(source(content))).toThrow(
      'Invalid linguistic chunking input or options.',
    );
  });
  it.each([
    null,
    undefined,
    [],
    42,
    {},
    { knowledgeSourceId: 'bad', content: 'texto' },
    { knowledgeSourceId: id, content: 42 },
    { ...source('texto'), extra: true },
  ])('rejects invalid source shape: %#', (input) => {
    expect(() => chunkLinguisticText(input)).toThrow(
      'Invalid linguistic chunking input or options.',
    );
  });
  it.each([
    null,
    [],
    42,
    { extra: true },
    { overlap: 32 },
    { maxChunkSize: 0 },
    { maxChunkSize: 1.5 },
    { maxChunkSize: Infinity },
    { maxChunkSize: Number.MAX_SAFE_INTEGER + 1 },
    { maxChunkSize: '256' },
    { maxOverlap: -1 },
    { maxOverlap: 0.5 },
    { maxOverlap: NaN },
    { maxOverlap: '32' },
    { maxOverlap: 256 },
    { maxChunkSize: 16 },
  ])(
    'rejects invalid or legacy options requiring an explicit prototype contract: %#',
    (options) => {
      expect(() => chunkLinguisticText(source('texto'), options)).toThrow(
        'Invalid linguistic chunking input or options.',
      );
    },
  );
  it('does not change the legacy version, exact overlap or output for already-published profiles', () => {
    const content = 'x'.repeat(600),
      options = { maxChunkSize: 256, overlap: 32 };
    const before = chunkKnowledgeText(source(content), options);
    expect(before.map((chunk) => [chunk.startOffset, chunk.endOffset])).toEqual(
      [
        [0, 256],
        [224, 480],
        [448, 600],
      ],
    );
    chunkLinguisticText(source(content));
    expect(chunkKnowledgeText(source(content), options)).toEqual(before);
    expect(TEXT_CHUNKING_VERSION).toBe('grapheme-window-v1');
    expect(LINGUISTIC_CHUNKING_PROTOTYPE_VERSION).not.toBe(
      TEXT_CHUNKING_VERSION,
    );
  });
  it.each(LINGUISTIC_COMPARISON_FIXTURES)(
    'compares both profiles on local fixture: $name',
    ({ content, name }) => {
      const previous = chunkKnowledgeText(source(content), {
        maxChunkSize: 256,
        overlap: 32,
      });
      const prototype = chunkLinguisticText(source(content), {
        maxChunkSize: 256,
        maxOverlap: 32,
      }).chunks;
      verify(content, previous, 256, 32);
      verify(content, prototype, 256, 32);
      expect(insideWordCuts(content, prototype)).toBeLessThanOrEqual(
        insideWordCuts(content, previous),
      );
      if (name !== 'Sequência sem separadores')
        expect(insideWordCuts(content, prototype)).toBe(0);
      if (
        name !== 'Sequência sem separadores' &&
        name !== 'Frase longa sem pontuação'
      )
        expect(insideSentenceCuts(content, prototype)).toBe(0);
    },
  );
});
