import { chunkKnowledgeText, TEXT_CHUNKING_VERSION } from './text-chunker.js';

const knowledgeSourceId = '0e791ac1-adc5-4bf4-853e-15d235d21d46';
const source = (content: string) => ({ knowledgeSourceId, content });
const graphemes = (text: string) =>
  Array.from(
    new Intl.Segmenter('pt', { granularity: 'grapheme' }).segment(text),
  );

/** Reconstruct by offsets, independently of the window size/overlap algorithm. */
function expectLossless(
  content: string,
  chunks: ReturnType<typeof chunkKnowledgeText>,
  maxChunkSize: number,
) {
  let coveredUntil = 0;
  let reconstructed = '';
  for (const [index, chunk] of chunks.entries()) {
    expect(chunk.index).toBe(index);
    expect(chunk.knowledgeSourceId).toBe(knowledgeSourceId);
    expect(chunk.startOffset).toBeLessThanOrEqual(coveredUntil);
    expect(chunk.endOffset).toBeGreaterThan(coveredUntil);
    expect(chunk.text).toBe(content.slice(chunk.startOffset, chunk.endOffset));
    expect(chunk.text.trim().length).toBeGreaterThan(0);
    expect(graphemes(chunk.text).length).toBeLessThanOrEqual(maxChunkSize);
    reconstructed += chunk.text.slice(coveredUntil - chunk.startOffset);
    coveredUntil = chunk.endOffset;
  }
  expect(coveredUntil).toBe(content.length);
  expect(reconstructed).toBe(content);
}

describe('chunkKnowledgeText (pure, without persistence)', () => {
  it('documents the published 256/32 profile: grapheme windows can split words and sentences', () => {
    const content =
      'A'.repeat(250) + 'palavrainteira segue na frase. ' + 'B'.repeat(300);
    const chunks = chunkKnowledgeText(source(content), {
      maxChunkSize: 256,
      overlap: 32,
    });
    expect(chunks[0]!.text).toBe('A'.repeat(250) + 'palavr');
    expect(chunks[1]!.startOffset).toBe(224);
    expectLossless(content, chunks, 256);
    expect(TEXT_CHUNKING_VERSION).toBe('grapheme-window-v1');
    const unicode = chunkKnowledgeText(source('😀'.repeat(257)), {
      maxChunkSize: 256,
      overlap: 32,
    });
    expect(unicode[0]!.endOffset).toBe(512);
    expect(unicode[1]!.startOffset).toBe(448);
    expectLossless('😀'.repeat(257), unicode, 256);
  });
  it('returns short Portuguese text verbatim with its source and offsets', () => {
    const content = '  Ação, coração e informação.\n';
    expect(chunkKnowledgeText(source(content))).toEqual([
      {
        knowledgeSourceId,
        index: 0,
        text: content,
        startOffset: 0,
        endOffset: content.length,
      },
    ]);
    expect(TEXT_CHUNKING_VERSION).toBe('grapheme-window-v1');
  });

  it('splits long text with the default 1,000/150 limits without losing content', () => {
    const content = 'Informação em português: ciência, ação e saúde.\n'.repeat(
      2_000,
    );
    const chunks = chunkKnowledgeText(source(content));
    expect(chunks.length).toBeGreaterThan(100);
    expect(chunks[0].text).toHaveLength(1_000);
    expect(chunks[1].startOffset).toBe(850);
    expectLossless(content, chunks, 1_000);
  });

  it('returns consecutive, ordered chunks with no overlap when disabled', () => {
    const content = 'abcdefghijkl';
    const chunks = chunkKnowledgeText(source(content), {
      maxChunkSize: 5,
      overlap: 0,
    });
    expect(
      chunks.map((chunk) => [chunk.text, chunk.startOffset, chunk.endOffset]),
    ).toEqual([
      ['abcde', 0, 5],
      ['fghij', 5, 10],
      ['kl', 10, 12],
    ]);
    expectLossless(content, chunks, 5);
  });

  it('shares exactly the configured overlap, including the final partial chunk', () => {
    const content = 'abcdefghijk';
    const chunks = chunkKnowledgeText(source(content), {
      maxChunkSize: 5,
      overlap: 2,
    });
    expect(chunks.map((chunk) => chunk.text)).toEqual([
      'abcde',
      'defgh',
      'ghijk',
    ]);
    const partial = chunkKnowledgeText(source(content + 'l'), {
      maxChunkSize: 5,
      overlap: 2,
    });
    expect(partial.map((chunk) => chunk.text)).toEqual([
      'abcde',
      'defgh',
      'ghijk',
      'jkl',
    ]);
    expectLossless(content + 'l', partial, 5);
  });

  it.each([1, 4, 5, 6, 10, 11])(
    'preserves all %i characters at exact size boundaries',
    (length) => {
      const content = 'x'.repeat(length);
      const chunks = chunkKnowledgeText(source(content), {
        maxChunkSize: 5,
        overlap: 0,
      });
      expect(chunks).toHaveLength(Math.ceil(length / 5));
      expectLossless(content, chunks, 5);
    },
  );

  it('does not emit a duplicate tail made only of overlap', () => {
    expect(
      chunkKnowledgeText(source('abcde'), { maxChunkSize: 5, overlap: 4 }),
    ).toHaveLength(1);
    const content = 'abcdefg';
    const chunks = chunkKnowledgeText(source(content), {
      maxChunkSize: 5,
      overlap: 4,
    });
    expect(chunks.map((chunk) => chunk.text)).toEqual([
      'abcde',
      'bcdef',
      'cdefg',
    ]);
    expectLossless(content, chunks, 5);
  });

  it('supports the smallest window size', () => {
    const chunks = chunkKnowledgeText(source('á🙂'), {
      maxChunkSize: 1,
      overlap: 0,
    });
    expect(chunks.map((chunk) => chunk.text)).toEqual(['á', '🙂']);
    expectLossless('á🙂', chunks, 1);
  });

  it('preserves decomposed accents, surrogate pairs and joined emoji as whole graphemes', () => {
    const content = 'a\u0301🙂👩🏽‍💻🇧🇷çã';
    const chunks = chunkKnowledgeText(source(content), {
      maxChunkSize: 2,
      overlap: 1,
    });
    expect(chunks.map((chunk) => chunk.text)).toEqual([
      'a\u0301🙂',
      '🙂👩🏽‍💻',
      '👩🏽‍💻🇧🇷',
      '🇧🇷ç',
      'çã',
    ]);
    expect(chunks[0].endOffset).toBe(4);
    expect(chunks[1].startOffset).toBe(2);
    expectLossless(content, chunks, 2);
  });

  it('does not normalize NFC/NFD or change original Unicode', () => {
    for (const content of ['ação', 'ação'.normalize('NFD')]) {
      expectLossless(
        content,
        chunkKnowledgeText(source(content), { maxChunkSize: 2, overlap: 0 }),
        2,
      );
    }
  });

  it('preserves CRLF, LF, tabs, paragraph breaks and leading/trailing whitespace', () => {
    const content = '  Um\r\nDois\n\nTrês\tquatro.  ';
    const chunks = chunkKnowledgeText(source(content), {
      maxChunkSize: 7,
      overlap: 2,
    });
    expectLossless(content, chunks, 7);
    for (const chunk of chunks) {
      expect(
        content[chunk.startOffset - 1] === '\r' &&
          content[chunk.startOffset] === '\n',
      ).toBe(false);
      expect(
        content[chunk.endOffset - 1] === '\r' &&
          content[chunk.endOffset] === '\n',
      ).toBe(false);
    }
  });

  it('is deterministic and does not mutate source/options or reuse result arrays', () => {
    const input = Object.freeze(source('Ação e ciência. '.repeat(100)));
    const options = Object.freeze({ maxChunkSize: 20, overlap: 3 });
    const first = chunkKnowledgeText(input, options);
    const second = chunkKnowledgeText(input, options);
    expect(second).toEqual(first);
    first[0].text = 'changed';
    expect(chunkKnowledgeText(input, options)).toEqual(second);
  });

  it('preserves a different valid source UUID on every chunk', () => {
    const otherId = '1e791ac1-adc5-4bf4-853e-15d235d21d46';
    const chunks = chunkKnowledgeText(
      { knowledgeSourceId: otherId, content: 'abcdef' },
      { maxChunkSize: 3, overlap: 0 },
    );
    expect(chunks.map((chunk) => chunk.knowledgeSourceId)).toEqual([
      otherId,
      otherId,
    ]);
  });

  it.each([
    '',
    ' ',
    '\r\n\t',
    '\u00a0',
    '\u0000',
    'a\u0000b',
    '\uD800',
    '\uDC00',
    'a\uD800b',
  ])('rejects empty or malformed content %#', (content) => {
    expect(() => chunkKnowledgeText(source(content))).toThrow(
      'Invalid text chunking input or options.',
    );
  });

  it.each([
    null,
    undefined,
    42,
    [],
    {},
    { content: 'texto' },
    { knowledgeSourceId, content: 42 },
    { knowledgeSourceId: 'invalid', content: 'texto' },
    { ...source('texto'), extra: true },
  ])('rejects invalid source shapes %#', (input) => {
    expect(() => chunkKnowledgeText(input)).toThrow(TypeError);
  });

  it.each([
    null,
    [],
    1,
    { extra: true },
    { maxChunkSize: 0 },
    { maxChunkSize: -1 },
    { maxChunkSize: 1.5 },
    { maxChunkSize: NaN },
    { maxChunkSize: Infinity },
    { maxChunkSize: Number.MAX_SAFE_INTEGER + 1 },
    { maxChunkSize: '1000' },
    { overlap: -1 },
    { overlap: 0.5 },
    { overlap: NaN },
    { overlap: Infinity },
    { overlap: '150' },
    { overlap: null },
    { maxChunkSize: null },
    { overlap: 1_000 },
    { overlap: 1_001 },
    { maxChunkSize: 100 },
  ])(
    'rejects invalid options and overlap without forward progress %#',
    (options) => {
      expect(() => chunkKnowledgeText(source('conteúdo'), options)).toThrow(
        'Invalid text chunking input or options.',
      );
    },
  );

  it.each(['abc     def', 'abc      '])(
    'rejects whitespace-only windows without silently discarding content %#',
    (content) => {
      expect(() =>
        chunkKnowledgeText(source(content), { maxChunkSize: 3, overlap: 0 }),
      ).toThrow('Text chunking would produce a whitespace-only chunk.');
    },
  );

  it('covers mixed Unicode content across many size and overlap combinations', () => {
    const content = 'ação🙂a\u0301👩🏽‍💻🇧🇷\r\nZ'.repeat(8);
    for (let maxChunkSize = 3; maxChunkSize <= 12; maxChunkSize++) {
      for (let overlap = 0; overlap < maxChunkSize; overlap++) {
        const chunks = chunkKnowledgeText(source(content), {
          maxChunkSize,
          overlap,
        });
        expectLossless(content, chunks, maxChunkSize);
      }
    }
  });
});
