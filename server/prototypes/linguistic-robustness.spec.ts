import { describe, expect, it } from 'vitest';
import { chunkLinguisticText } from './linguistic-chunker.js';
import { chunkKnowledgeText } from '../src/knowledge/text-chunker.js';
import {
  prototypeSource as source,
  verifyLiteralChunks as verify,
} from './linguistic-test-helpers.js';

const whitespaceError =
  'Linguistic chunking cannot cover a whitespace-only window.';
describe('7.12B whitespace feasibility and compatibility analysis', () => {
  it('reconsiders a representable trailing whitespace window', () => {
    const content = 'abc   ';
    const result = chunkLinguisticText(source(content), {
      maxChunkSize: 4,
      maxOverlap: 0,
    });
    expect(
      result.chunks.map((c) => [c.startOffset, c.endOffset, c.text]),
    ).toEqual([
      [0, 2, 'ab'],
      [2, 6, 'c   '],
    ]);
    verify(content, result.chunks, 4, 0);
  });
  it('reconsiders the default 256/32 tail without exceeding either limit', () => {
    const content = 'a'.repeat(255) + '  ';
    const result = chunkLinguisticText(source(content));
    expect(result.chunks.map((c) => [c.startOffset, c.endOffset])).toEqual([
      [0, 254],
      [254, 257],
    ]);
    verify(content, result.chunks, 256, 32);
  });
  it.each([' ', '\t', '\r\n', '\u2028', '\u2029', '\u00a0'])(
    'rebalances repeated separators literally: %j',
    (separator) => {
      const content = 'abc' + separator.repeat(6) + 'd';
      const result = chunkLinguisticText(source(content), {
        maxChunkSize: 4,
        maxOverlap: 0,
      });
      verify(content, result.chunks, 4, 0);
      expect(
        chunkLinguisticText(source(content), {
          maxChunkSize: 4,
          maxOverlap: 0,
        }),
      ).toEqual(result);
    },
  );
  it('preserves UTF-16 and grapheme boundaries while rebalancing combined Unicode', () => {
    const content = 'a\u0301🙂👩🏽‍💻' + '\r\n\u2029\u2028'.repeat(2) + '🇧🇷';
    verify(
      content,
      chunkLinguisticText(source(content), { maxChunkSize: 4, maxOverlap: 0 })
        .chunks,
      4,
      0,
    );
  });
  it('uses complete overlap when no zero-overlap partition exists', () => {
    const content = 'a    b    c';
    expect(() =>
      chunkLinguisticText(source(content), { maxChunkSize: 3, maxOverlap: 0 }),
    ).toThrow(whitespaceError);
    const result = chunkLinguisticText(source(content), {
      maxChunkSize: 3,
      maxOverlap: 1,
    });
    verify(content, result.chunks, 3, 1);
    expect(
      result.chunks.some(
        (c, i) => i && c.startOffset < result.chunks[i - 1]!.endOffset,
      ),
    ).toBe(true);
  });
  it.each(['    a', 'a    ', 'a       b', '\r\n\u2028\u2029 a'])(
    'rejects genuinely impossible coverage: %j',
    (content) => {
      expect(() =>
        chunkLinguisticText(source(content), {
          maxChunkSize: 4,
          maxOverlap: 0,
        }),
      ).toThrow(whitespaceError);
    },
  );
  it('matches an independent exhaustive oracle including complete-word overlap', () => {
    // Alphabet {a, space}: internal word boundaries are exactly character transitions.
    // No sentence/paragraph boundary occurs inside these strings.
    const possible = (text: string, size: number, overlap: number): boolean => {
      const failed = new Set<string>();
      const boundary = (p: number) =>
        p === 0 || p === text.length || text[p - 1] !== text[p];
      const search = (start: number, covered: number): boolean => {
        const key = start + ':' + covered;
        if (failed.has(key)) return false;
        for (
          let end = covered + 1;
          end <= Math.min(start + size, text.length);
          end++
        ) {
          if (!text.slice(start, end).trim()) continue;
          if (end === text.length || search(end, end)) return true;
          if (boundary(end))
            for (
              let next = Math.max(start + 1, end - overlap);
              next < end;
              next++
            )
              if (
                boundary(next) &&
                text.slice(next, end).trim() &&
                search(next, end)
              )
                return true;
        }
        failed.add(key);
        return false;
      };
      return search(0, 0);
    };
    let checked = 0;
    for (let length = 1; length <= 7; length++)
      for (let mask = 1; mask < 2 ** length; mask++) {
        const content = Array.from({ length }, (_, i) =>
          mask & (1 << i) ? 'a' : ' ',
        ).join('');
        for (let size = 1; size <= 4; size++)
          for (let overlap = 0; overlap < size; overlap++) {
            const options = { maxChunkSize: size, maxOverlap: overlap };
            if (possible(content, size, overlap))
              verify(
                content,
                chunkLinguisticText(source(content), options).chunks,
                size,
                overlap,
              );
            else
              expect(() =>
                chunkLinguisticText(source(content), options),
              ).toThrow(whitespaceError);
            checked++;
          }
      }
    expect(checked).toBe(2470);
  });
  it('records the capacity limitation without raising the worker envelope', () => {
    const content = ('a'.repeat(127) + '\n\n').repeat(500);
    expect(Buffer.byteLength(content)).toBe(64_500);
    expect(chunkLinguisticText(source(content)).chunks).toHaveLength(500);
    expect(
      chunkKnowledgeText(source(content), { maxChunkSize: 256, overlap: 32 }),
    ).toHaveLength(288);
    // Analysis fixture only: redistribute separators, keeping every 127-letter
    // paragraph text whole. Two paragraphs occupy 256; the next with both
    // external separators occupies 131. This policy is NOT in the chunker.
    const cuts = [0];
    for (let group = 0; group < 166; group++)
      cuts.push(group * 387 + 256, (group + 1) * 387);
    cuts.push(64_371, 64_500);
    const proposal = cuts.slice(1).map((endOffset, index) => ({
      knowledgeSourceId: source('').knowledgeSourceId,
      index,
      startOffset: cuts[index]!,
      endOffset,
      text: content.slice(cuts[index], endOffset),
    }));
    expect(proposal).toHaveLength(334);
    verify(content, proposal, 256, 0);
    expect(
      proposal
        .flatMap((c) => c.text.match(/a+/gu) ?? [])
        .every((paragraph) => paragraph.length === 127),
    ).toBe(true);
  });
  it('records the strict-extractor header limitation without changing selection', () => {
    const content =
      '# AZUL-17\n\n' +
      'Atributo confirmado no corpo sem novo paragrafo '.repeat(8);
    const result = chunkLinguisticText(source(content));
    expect(result.chunks[0]!.text).toBe('# AZUL-17\n\n');
    expect(
      chunkKnowledgeText(source(content), {
        maxChunkSize: 256,
        overlap: 32,
      })[0]!.text,
    ).toContain('Atributo');
  });
});
