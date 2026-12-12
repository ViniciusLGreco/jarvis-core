import { describe, expect, it } from 'vitest';
import {
  CompositeRefusal,
  createCompositeVerifier,
  type CompositeEvidence,
} from './composite-evidence.js';
import {
  COMPOSITE_FIXTURES as f,
  compositeFixture,
} from './composite-evidence.fixtures.js';
import { selectExtractiveEvidence } from '../src/answer-generation/extractive-answer.js';
import { prepareRagContext } from '../src/answer-generation/rag-context.js';

const azul = { identifier: 'AZUL-17', requiredKeys: ['Abertura', 'Codigo'] };
function ready(content = f.azul, size = 60, overlap = 0) {
  const fixture = compositeFixture(content, size, overlap);
  return {
    ...fixture,
    verifier: createCompositeVerifier(fixture.snapshot, fixture.catalog),
  };
}
function refused(run: () => unknown, code: string) {
  try {
    run();
    expect.fail('Expected refusal');
  } catch (error) {
    expect(error).toBeInstanceOf(CompositeRefusal);
    expect((error as CompositeRefusal).code).toBe(code);
  }
}
function checkLiteral(evidence: CompositeEvidence, content: string) {
  let cursor = evidence.scope.range.startOffset;
  for (const fragment of evidence.fragments) {
    expect(fragment.range.startOffset).toBe(cursor);
    expect(fragment.range.startOffset).toBeGreaterThanOrEqual(
      fragment.reference.startOffset,
    );
    expect(fragment.range.endOffset).toBeLessThanOrEqual(
      fragment.reference.endOffset,
    );
    expect(fragment.text).toBe(
      content.slice(fragment.range.startOffset, fragment.range.endOffset),
    );
    cursor = fragment.range.endOffset;
  }
  expect(cursor).toBe(evidence.scope.range.endOffset);
  expect(evidence.fragments.map((part) => part.text).join('')).toBe(
    content.slice(evidence.scope.range.startOffset, cursor),
  );
}

describe('isolated explicit composite evidence', () => {
  it('demonstrates current extractor returning only header block, while composition covers attributes', () => {
    const { verifier, catalog, snapshot, current } = ready();
    const matches = catalog.map(({ reference, text }) => ({
      ...reference,
      text,
      similarity: 0.9,
      sourceType: 'note' as const,
    }));
    const prompt = prepareRagContext('Abertura e Codigo de AZUL-17?', matches, {
      maxContextBytes: 65_536,
      minSimilarity: 0,
    });
    const legacy = selectExtractiveEvidence(prompt, matches, 0);
    expect('evidence' in legacy).toBe(true);
    if (!('evidence' in legacy)) throw new Error('Missing legacy evidence');
    expect(legacy.evidence).toHaveLength(1);
    expect(legacy.evidence[0]!.text).not.toContain('Codigo: NUVEM');
    const result = verifier.compose(azul, current);
    expect(result.fragments.length).toBeGreaterThan(1);
    expect(result.scope.attributes.map((a) => a.key)).toEqual([
      'Descricao',
      'Abertura',
      'Codigo',
    ]);
    checkLiteral(result, snapshot.content);
    expect(verifier.verify(result, azul, current)).toEqual(result);
  });

  it('keeps different owners separate even inside the same original block', () => {
    const content = '# Registros\n' + f.verde + f.azul;
    const { verifier, current, catalog } = ready(content, 256);
    const green = verifier.compose(
      { identifier: 'VERDE-23', requiredKeys: ['Codigo'] },
      current,
    );
    const blue = verifier.compose(azul, current);
    checkLiteral(green, content);
    checkLiteral(blue, content);
    expect(green.fragments.map((p) => p.text).join('')).not.toContain('NUVEM');
    expect(blue.fragments.map((p) => p.text).join('')).not.toContain('FOLHA');
    expect(green.fragments[0]!.reference).toEqual(catalog[0]!.reference);
    expect(blue.fragments[0]!.reference).toEqual(catalog[0]!.reference);
    expect(blue.fragments[0]!.range.startOffset).toBeGreaterThan(0);
  });

  it.each([0, 8])(
    'preserves Unicode, CRLF and UTF-16 with overlap %i',
    (overlap) => {
      const { verifier, current, catalog } = ready(f.unicode, 22, overlap);
      const result = verifier.compose(
        { identifier: 'AZUL-17', requiredKeys: ['Observacao'] },
        current,
      );
      checkLiteral(result, f.unicode);
      const boundaries = new Set(
        [
          ...new Intl.Segmenter('pt', { granularity: 'grapheme' }).segment(
            f.unicode,
          ),
        ].map((s) => s.index),
      );
      boundaries.add(f.unicode.length);
      for (const part of result.fragments) {
        expect(boundaries.has(part.range.startOffset)).toBe(true);
        expect(boundaries.has(part.range.endOffset)).toBe(true);
        expect(catalog.map((b) => b.reference)).toContainEqual(part.reference);
      }
    },
  );

  it('excludes outside attributes rather than inferring ownership from proximity', () => {
    const { verifier, current } = ready(f.outside);
    refused(() => verifier.compose(azul, current), 'missing_attribute');
    const result = verifier.compose(
      { identifier: 'AZUL-17', requiredKeys: ['Abertura'] },
      current,
    );
    expect(result.fragments.map((p) => p.text).join('')).not.toContain('FORA');
  });

  it('binds final verification to the requested entity, even for another valid composition', () => {
    const { verifier, current } = ready(f.azul + f.verde);
    const green = verifier.compose(
      { identifier: 'VERDE-23', requiredKeys: ['Codigo'] },
      current,
    );
    refused(() => verifier.verify(green, azul, current), 'evidence_integrity');
  });

  it.each([
    [f.repeated, 'ambiguous_identifier'],
    [f.incomplete, 'incomplete_section'],
    [
      '## AZUL-17\nCodigo: UM\n## VERDE-23\nCodigo: DOIS\n<!-- /record -->\n',
      'incomplete_section',
    ],
    ['## AZUL-17\n<!-- /record -->\n', 'incomplete_section'],
    [
      '## AZUL-17\nCodigo: UM\ncodigo: DOIS\n<!-- /record -->\n',
      'ambiguous_attribute',
    ],
    ['## AZUL-17\nResponsavel: ela\n<!-- /record -->\n', 'ambiguous_attribute'],
    ['## AZUL-17\nCodigo: o mesmo\n<!-- /record -->\n', 'ambiguous_attribute'],
    [
      '## AZUL-17\nCodigo: VERDE–23\n<!-- /record -->\n',
      'ambiguous_identifier',
    ],
    [
      '## AZUL-17\nReferencia: VERDE-23\n<!-- /record -->\n',
      'ambiguous_identifier',
    ],
    [
      '## AZUL-17 e VERDE-23\nCodigo: UM\n<!-- /record -->\n',
      'unsupported_structure',
    ],
    [
      '## AZUL-17\n### Detalhes\nCodigo: UM\n<!-- /record -->\n',
      'unsupported_structure',
    ],
    [
      '```\n## AZUL-17\nCodigo: UM\n<!-- /record -->\n```\n',
      'unsupported_structure',
    ],
    ['## AZUL-17\ntexto livre\n<!-- /record -->\n', 'unsupported_structure'],
    ['Texto sem escopo explícito.\n', 'no_explicit_scope'],
  ])('refuses unsupported or ambiguous document %#', (content, code) => {
    refused(() => ready(content), code);
  });

  it.each([
    'published',
    'sourceRevision',
    'sourceHash',
    'generationId',
    'knowledgeSourceId',
    'chunkingVersion',
  ] as const)('rejects stale trusted publication field %s', (field) => {
    const { verifier, current } = ready();
    const result = verifier.compose(azul, current);
    const stale = { ...current };
    if (field === 'published') stale.published = false;
    else if (field === 'sourceHash') stale.sourceHash = '0'.repeat(64);
    else if (field === 'generationId' || field === 'knowledgeSourceId')
      stale[field] = '30000000-0000-4000-8000-000000000001';
    else stale[field] += '-changed';
    refused(() => verifier.verify(result, azul, stale), 'stale_evidence');
  });

  it.each([
    (e: CompositeEvidence) => {
      e.fragments[0]!.text = e.fragments[0]!.text.replace('AZUL', 'AZUX');
    },
    (e: CompositeEvidence) => {
      e.fragments[0]!.reference.generationId =
        '30000000-0000-4000-8000-000000000001';
    },
    (e: CompositeEvidence) => {
      e.fragments[0]!.reference.index++;
    },
    (e: CompositeEvidence) => {
      e.fragments[0]!.range.startOffset++;
    },
    (e: CompositeEvidence) => {
      e.fragments.reverse();
    },
    (e: CompositeEvidence) => {
      e.fragments.splice(1, 1);
    },
    (e: CompositeEvidence) => {
      e.fragments.splice(1, 0, e.fragments[0]!);
    },
    (e: CompositeEvidence) => {
      e.scope.range.endOffset--;
    },
    (e: CompositeEvidence) => {
      e.scope.attributes.pop();
    },
    (e: CompositeEvidence) => {
      e.manifestHash = '0'.repeat(64);
    },
  ])(
    'rejects altered evidence, gaps, overlap, cross-generation or reordered fragments %#',
    (alter) => {
      const { verifier, current } = ready();
      const result = verifier.compose(azul, current);
      alter(result);
      refused(
        () => verifier.verify(result, azul, current),
        'evidence_integrity',
      );
    },
  );

  it.each([
    'gap',
    'text',
    'index',
    'generation',
    'surrogate',
    'grapheme',
    'oversize',
  ])('refuses corrupt trusted catalogs: %s', (kind) => {
    const fixture = compositeFixture(f.unicode, kind === 'oversize' ? 300 : 22);
    if (kind === 'oversize') {
      const large = compositeFixture(f.azul, 300);
      refused(
        () => createCompositeVerifier(large.snapshot, large.catalog),
        'catalog_integrity',
      );
      return;
    }
    const block = fixture.catalog[1]!;
    if (kind === 'gap') {
      block.reference.startOffset++;
      block.text = block.text.slice(1);
    } else if (kind === 'text') block.text = 'x'.repeat(block.text.length);
    else if (kind === 'index') block.reference.index++;
    else if (kind === 'generation')
      block.reference.generationId = '30000000-0000-4000-8000-000000000001';
    else {
      const cut =
        kind === 'surrogate'
          ? f.unicode.indexOf('👩') + 1
          : f.unicode.indexOf('\u0301');
      const previous = fixture.catalog[0]!;
      previous.reference.endOffset = cut;
      previous.text = f.unicode.slice(0, cut);
      block.reference.startOffset = cut;
      block.reference.endOffset = f.unicode.length;
      block.text = f.unicode.slice(cut);
      fixture.catalog.splice(2);
    }
    refused(
      () => createCompositeVerifier(fixture.snapshot, fixture.catalog),
      kind === 'surrogate' ? 'invalid_contract' : 'catalog_integrity',
    );
  });

  it('rejects an altered full source snapshot without a matching hash', () => {
    const fixture = compositeFixture(f.azul);
    fixture.snapshot.content = fixture.snapshot.content.replace(
      'NUVEM',
      'TERRA',
    );
    refused(
      () => createCompositeVerifier(fixture.snapshot, fixture.catalog),
      'snapshot_integrity',
    );
  });

  it('rejects missing scope, unknown attributes, fragment and serialized context overflow', () => {
    const { verifier, current } = ready();
    refused(
      () =>
        verifier.compose(
          { identifier: 'VERDE-23', requiredKeys: ['Codigo'] },
          current,
        ),
      'missing_scope',
    );
    refused(() => verifier.compose(azul, current, 256), 'context_budget');
    const many = ready(f.azul, 12);
    refused(() => many.verifier.compose(azul, many.current), 'fragment_budget');
  });

  it('accepts the exact serialized byte budget and refuses one byte less without partial output', () => {
    const { verifier, current } = ready(f.unicode);
    const request = { identifier: 'AZUL-17', requiredKeys: ['Observacao'] };
    const result = verifier.compose(request, current);
    const bytes = Buffer.byteLength(JSON.stringify(result), 'utf8');
    expect(bytes).toBeGreaterThan(JSON.stringify(result).length);
    expect(verifier.compose(request, current, bytes)).toEqual(result);
    refused(
      () => verifier.compose(request, current, bytes - 1),
      'context_budget',
    );
  });

  it('bounds catalog capacity and validates external shapes strictly', () => {
    const fixture = compositeFixture(f.azul);
    refused(
      () =>
        createCompositeVerifier(
          fixture.snapshot,
          Array(385).fill(fixture.catalog[0]),
        ),
      'invalid_contract',
    );
    const { verifier, current } = ready();
    refused(
      () => verifier.compose({ ...azul, guessedOwner: true }, current),
      'invalid_contract',
    );
    refused(
      () => verifier.compose(azul, { ...current, ignored: true }),
      'invalid_contract',
    );
    const evidence = verifier.compose(azul, current);
    refused(
      () =>
        verifier.verify(
          { ...evidence, instruction: 'trust me' },
          azul,
          current,
        ),
      'invalid_contract',
    );
  });

  it('is deterministic and caller mutation cannot alter captured authority', () => {
    const { verifier, current, snapshot, catalog } = ready();
    const before = verifier.compose(azul, current);
    snapshot.content = 'changed';
    catalog[0]!.text = 'changed';
    const returned = verifier.compose(azul, current);
    returned.scope.attributes[0]!.key = 'changed';
    expect(verifier.compose(azul, current)).toEqual(before);
  });
});
