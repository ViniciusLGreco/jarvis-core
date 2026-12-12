import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SemanticKnowledgeMatch } from '../knowledge/knowledge-semantic-search.service.js';
import { contextBytes } from './llm-contract.js';
import { selectSemanticEvidence } from './semantic-evidence.js';
import { RagAnswerService } from './rag-answer.service.js';
import { OllamaLlmProvider } from './ollama-llm.provider.js';

const question = 'O que é um Design System?';
const options = { maxContextBytes: 2048, minSimilarity: 0.7 };
function rows(
  texts = [
    'Design System: componentes e padrões 😀.\r\n',
    'Design System é um conjunto de decisões, não somente componentes.',
  ],
): SemanticKnowledgeMatch[] {
  return texts.map((text, i) => ({
    knowledgeSourceId: `10000000-0000-4000-8000-00000000000${i + 1}`,
    generationId: `20000000-0000-4000-8000-00000000000${i + 1}`,
    sourceType: 'note',
    index: 2,
    startOffset: 51,
    endOffset: 51 + text.length,
    text,
    similarity: 0.9,
  }));
}
function fixture(maxContextBytes = 2048, withOllama = false) {
  const search = vi.fn().mockResolvedValue(rows());
  const checkReferences = vi.fn().mockImplementation(async (refs) => refs);
  const whenIdle = vi.fn().mockResolvedValue(undefined);
  const retrieval = { search, checkReferences, whenIdle };
  const service = new RagAnswerService(retrieval, {
    ...options,
    maxContextBytes,
    ...(withOllama
      ? {
          ollama: {
            host: '127.0.0.1',
            port: 11434,
            model: 'synthetic:teste',
            contextWindowTokens: 2048,
            maxPromptBytes: 4096,
            maxOutputTokens: 256,
          },
        }
      : {}),
  });
  const generate = vi
    .spyOn(OllamaLlmProvider.prototype, 'generate')
    .mockRejectedValue(new Error('LLM forbidden'));
  return { service, retrieval, search, checkReferences, whenIdle, generate };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
async function tick() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('semantic evidence, isolated retrieval fixtures', () => {
  it.each([1, 2])(
    'preserves %i literal blocks and their independent references',
    (count) => {
      const matches = rows().slice(0, count),
        original = structuredClone(matches);
      const selected = selectSemanticEvidence(question, matches, options);
      expect(selected).toEqual({
        selection: { omittedForBudget: 0, ordering: 'term_proximity' },
        evidence: matches.map(
          ({
            text,
            knowledgeSourceId,
            generationId,
            index,
            startOffset,
            endOffset,
          }) => ({
            text,
            reference: {
              knowledgeSourceId,
              generationId,
              index,
              startOffset,
              endOffset,
            },
          }),
        ),
      });
      expect(matches).toEqual(original);
    },
  );
  it('retains equal text from different sources and overlapping blocks of one source', () => {
    const matches = rows([
      'Design System 😀 Design System',
      'Design System 😀 Design System',
    ]);
    const overlap = {
      ...matches[0]!,
      index: 3,
      startOffset: 68,
      endOffset: 81,
      text: 'Design System',
    };
    // Match the real UTF-16 suffix; emoji occupies two units.
    overlap.startOffset = matches[0]!.endOffset - overlap.text.length;
    overlap.endOffset = matches[0]!.endOffset;
    const selected = selectSemanticEvidence(
      question,
      [...matches, overlap],
      options,
    );
    expect(
      'evidence' in selected && selected.evidence.map((e) => e.text),
    ).toEqual([matches[0]!.text, matches[1]!.text, overlap.text]);
  });
  it.each(
    [
      [],
      rows(['Outro assunto']),
      rows().map((r) => ({ ...r, similarity: 0.699999 })),
    ].map((matches) => [matches]),
  )('abstains for empty, irrelevant or below-floor recovery', (matches) => {
    expect(selectSemanticEvidence(question, matches, options)).toEqual({
      reason: 'insufficient_evidence',
    });
  });
  it('requires all informative terms in each block, without joining terms across sources', () => {
    expect(
      selectSemanticEvidence(question, rows(['Design', 'System']), options),
    ).toEqual({ reason: 'insufficient_evidence' });
    expect(selectSemanticEvidence('O que é?', rows(), options)).toEqual({
      reason: 'unsupported_question',
    });
    expect(
      selectSemanticEvidence(
        question,
        rows().map((r) => ({ ...r, similarity: 0.7 })),
        options,
      ),
    ).toHaveProperty('evidence');
  });
  it('counts the serialized context and selects only whole blocks that fit', () => {
    const matches = rows();
    const selected = selectSemanticEvidence(question, matches, options);
    if (!('evidence' in selected)) throw new Error('fixture');
    const size = contextBytes({
      trust: 'untrusted',
      status: 'available',
      excerpts: selected.evidence,
    });
    expect(
      selectSemanticEvidence(question, matches, {
        ...options,
        maxContextBytes: size,
      }),
    ).toEqual(selected);
    expect(
      selectSemanticEvidence(question, matches, {
        ...options,
        maxContextBytes: size - 1,
      }),
    ).toEqual({
      evidence: [selected.evidence[0]],
      selection: { omittedForBudget: 1, ordering: 'term_proximity' },
    });
    const singleSize = contextBytes({
      trust: 'untrusted',
      status: 'available',
      excerpts: [selected.evidence[0]!],
    });
    expect(
      selectSemanticEvidence(question, [matches[0]], {
        ...options,
        maxContextBytes: singleSize - 1,
      }),
    ).toEqual({ reason: 'context_budget' });
  });
  it('skips an oversized first candidate and retains later complete blocks from different sources', () => {
    const matches = rows([
      'Design System: ' + '😀'.repeat(1000),
      'Design System: padrões 😀.\r\n',
      'Design System: documentação.',
    ]);
    const selected = selectSemanticEvidence(question, matches, options);
    expect(selected).toMatchObject({ selection: { omittedForBudget: 1 } });
    if (!('evidence' in selected)) throw new Error('fixture');
    expect(selected.evidence.map((e) => e.text)).toEqual(
      matches.slice(1).map((r) => r.text),
    );
    for (const [i, item] of selected.evidence.entries()) {
      const row = matches[i + 1]!;
      expect(item.reference).toEqual({
        knowledgeSourceId: row.knowledgeSourceId,
        generationId: row.generationId,
        index: row.index,
        startOffset: row.startOffset,
        endOffset: row.endOffset,
      });
      expect(item.reference.endOffset - item.reference.startOffset).toBe(
        item.text.length,
      );
    }
    expect(
      contextBytes({
        trust: 'untrusted',
        status: 'available',
        excerpts: selected.evidence,
      }),
    ).toBeLessThanOrEqual(2048);
  });
  it('recognizes the narrow functional question prefix without requiring a literal verb in the evidence', () => {
    expect(
      selectSemanticEvidence(
        'Para que serve um Design System?',
        rows(),
        options,
      ),
    ).toHaveProperty('evidence');
    expect(
      selectSemanticEvidence(
        '  PARA QUE SERVE um Design System?',
        rows(),
        options,
      ),
    ).toHaveProperty('evidence');
    expect(selectSemanticEvidence('Para que serve?', rows(), options)).toEqual({
      reason: 'unsupported_question',
    });
  });
  it('prioritizes nearby subject terms before packing the unchanged budget and reports displaced candidates', () => {
    const matches = rows([
      'Design citado em vários parágrafos sobre outra questão antes de System.',
      'Design System: definição 😀.',
    ]);
    matches[0]!.similarity = 0.99;
    matches[1]!.similarity = 0.7;
    const selected = selectSemanticEvidence(question, matches, options);
    if (!('evidence' in selected)) throw new Error('fixture');
    expect(selected.evidence.map((e) => e.text)).toEqual([
      matches[1]!.text,
      matches[0]!.text,
    ]);
    const maxContextBytes = Math.max(
      ...selected.evidence.map((e) =>
        contextBytes({
          trust: 'untrusted',
          status: 'available',
          excerpts: [e],
        }),
      ),
    );
    expect(
      selectSemanticEvidence(question, matches, {
        ...options,
        maxContextBytes,
      }),
    ).toEqual({
      evidence: [selected.evidence[0]],
      selection: { omittedForBudget: 1, ordering: 'term_proximity' },
    });
    matches[1]!.similarity = 0.699999;
    expect(selectSemanticEvidence(question, matches, options)).toMatchObject({
      evidence: [{ text: matches[0]!.text }],
    });
  });
  it('keeps title metadata outside factual text, counts its serialized bytes and preserves legacy references', () => {
    const matches = rows()
      .slice(0, 1)
      .map((row) => ({ ...row, sourceTitle: 'Definição: "Design System" 😀' }));
    const selected = selectSemanticEvidence(question, matches, options);
    if (!('evidence' in selected)) throw new Error('fixture');
    expect(selected.evidence[0]).toMatchObject({
      sourceTitle: matches[0]!.sourceTitle,
      text: matches[0]!.text,
      reference: {
        startOffset: 51,
        endOffset: matches[0]!.endOffset,
        index: 2,
      },
    });
    const maxContextBytes = contextBytes({
      trust: 'untrusted',
      status: 'available',
      excerpts: selected.evidence,
    });
    expect(
      selectSemanticEvidence(question, matches, {
        ...options,
        maxContextBytes,
      }),
    ).toEqual(selected);
    expect(
      selectSemanticEvidence(question, matches, {
        ...options,
        maxContextBytes: maxContextBytes - 1,
      }),
    ).toEqual({ reason: 'context_budget' });
    expect(
      selectSemanticEvidence(
        question,
        [
          {
            ...matches[0],
            text: 'Outro assunto.',
            endOffset: 51 + 'Outro assunto.'.length,
          },
        ],
        options,
      ),
    ).toEqual({ reason: 'insufficient_evidence' });
  });
  it('rejects inconsistent or unsafe title metadata before delivering any evidence', () => {
    expect(() =>
      selectSemanticEvidence(
        question,
        [{ ...rows()[0], sourceTitle: 'Texto\u000cprivado' }],
        options,
      ),
    ).toThrow('INVALID_CONTEXT');
    const matches = rows(['Design System: A.', 'Design System: A.']).map(
      (row, i) => ({
        ...row,
        knowledgeSourceId: rows()[0]!.knowledgeSourceId,
        generationId: rows()[0]!.generationId,
        sourceTitle: i ? 'Título B' : 'Título A',
      }),
    );
    expect(() => selectSemanticEvidence(question, matches, options)).toThrow(
      'INVALID_CONTEXT',
    );
  });
  it.each([
    'Qual é a senha do meu roteador?',
    'Para que serve um roteador?',
    'Para que serve um Design System para senhas?',
    'Como Design System serve senhas?',
  ])(
    'keeps subject and qualifiers as relevance guards, even at high similarity: %s',
    (text) => {
      expect(selectSemanticEvidence(text, rows(), options)).toEqual({
        reason: 'insufficient_evidence',
      });
    },
  );
  it('verifies only the selected subset, withholds it entirely if invalidated and never calls the LLM', async () => {
    const f = fixture();
    const matches = rows([
      'Design System: padrões 😀.',
      'Design System: ' + 'x'.repeat(2500),
    ]);
    f.search.mockResolvedValue(matches);
    const answer = await f.service.answer('Para que serve um Design System?', {
      mode: 'semantic',
    });
    expect(answer).toMatchObject({
      status: 'evidence',
      selection: { omittedForBudget: 1 },
      evidence: [{ text: matches[0]!.text }],
    });
    expect(f.checkReferences.mock.calls[0]![0]).toEqual([
      {
        knowledgeSourceId: matches[0]!.knowledgeSourceId,
        generationId: matches[0]!.generationId,
      },
    ]);
    f.checkReferences.mockResolvedValue([]);
    expect(await f.service.answer(question, { mode: 'semantic' })).toEqual({
      status: 'abstained',
      support: 'unverified',
      reason: 'stale_evidence',
    });
    expect(f.generate).not.toHaveBeenCalled();
    await f.service.close();
  });
  it.each(['offset', 'generation', 'overlap', 'control'] as const)(
    'rejects corrupt %s provenance without partial output',
    (kind) => {
      const matches = rows();
      if (kind === 'offset') matches[1]!.endOffset++;
      if (kind === 'control') {
        matches[1]!.text = 'Design System\u0000';
        matches[1]!.endOffset = 51 + matches[1]!.text.length;
      }
      if (kind === 'generation')
        matches[1]!.knowledgeSourceId = matches[0]!.knowledgeSourceId;
      if (kind === 'overlap') {
        Object.assign(matches[1]!, matches[0]);
        matches[1]!.text = matches[0]!.text.replace('padrões', 'PADRÕES');
      }
      expect(() => selectSemanticEvidence(question, matches, options)).toThrow(
        'INVALID_CONTEXT',
      );
    },
  );
  it.each([false, true])(
    'checks every source without LLM calls (Ollama configured: %s)',
    async (withOllama) => {
      const f = fixture(2048, withOllama);
      expect(
        await f.service.answer(question, { mode: 'semantic' }),
      ).toMatchObject({
        status: 'evidence',
        support: 'unverified',
        consistency: 'unchanged',
        evidence: [{ text: rows()[0]!.text }, { text: rows()[1]!.text }],
      });
      expect(f.checkReferences).toHaveBeenCalledWith(
        rows().map(({ knowledgeSourceId, generationId }) => ({
          knowledgeSourceId,
          generationId,
        })),
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(f.generate).not.toHaveBeenCalled();
      await f.service.close();
    },
  );
  it('withholds every block if any source was invalidated, and sanitizes verification failure', async () => {
    const f = fixture();
    f.checkReferences.mockResolvedValue([rows()[0]]);
    expect(await f.service.answer(question, { mode: 'semantic' })).toEqual({
      status: 'abstained',
      support: 'unverified',
      reason: 'stale_evidence',
    });
    f.checkReferences.mockRejectedValue(new Error('PRIVATE_SQL'));
    await expect(
      f.service.answer(question, { mode: 'semantic' }),
    ).rejects.toMatchObject({
      code: 'VERIFICATION_FAILED',
      message: 'RAG answer failed: VERIFICATION_FAILED.',
    });
    await f.service.close();
  });
  it.each(['extractive', 'semantic'] as const)(
    'preserves AZUL-17/VERDE-23 strict selection in %s',
    async (mode) => {
      const f = fixture();
      f.search.mockResolvedValue(
        rows([
          '# AZUL-17\nAbre às 09h; código LUME.',
          '# VERDE-23\nAbre às 11h; código BRISA.',
        ]).map((row) => ({
          ...row,
          index: 0,
          startOffset: 0,
          endOffset: row.text.length,
        })),
      );
      expect(
        await f.service.answer('Horários e códigos AZUL-17 e VERDE-23?', {
          mode,
        }),
      ).toMatchObject({
        status: 'extractive',
        evidence: [
          { text: expect.stringContaining('LUME') },
          { text: expect.stringContaining('BRISA') },
        ],
      });
      expect(
        await f.service.answer('Compare AZUL-17 e VERDE-23', { mode }),
      ).toMatchObject({ status: 'abstained', reason: 'ambiguous_scope' });
      expect(await f.service.answer('azul-17?', { mode })).toMatchObject({
        status: 'abstained',
        reason: 'unsupported_question',
      });
      await f.service.close();
    },
  );
  it('keeps the previous natural extraction ambiguity rule and explicit semantic selection separate', async () => {
    const f = fixture();
    expect(
      await f.service.answer(question, { mode: 'extractive' }),
    ).toMatchObject({ status: 'abstained', reason: 'ambiguous_scope' });
    expect(
      await f.service.answer(question, { mode: 'semantic' }),
    ).toHaveProperty('status', 'evidence');
    expect(
      await f.service.answer('Para que serve um Design System?', {
        mode: 'extractive',
      }),
    ).toMatchObject({ status: 'abstained', reason: 'insufficient_evidence' });
    expect(
      await f.service.answer('Para que serve um Design System?', {
        mode: 'semantic',
      }),
    ).toHaveProperty('status', 'evidence');
    await f.service.close();
  });
  it.each(['abort', 'timeout'] as const)(
    'retains shared admission until verification drains after %s',
    async (interruption) => {
      vi.useFakeTimers();
      const f = fixture(),
        wait = deferred<unknown[]>(),
        idle = deferred<void>();
      f.checkReferences.mockImplementation(async () => {
        f.whenIdle.mockReturnValue(idle.promise);
        return wait.promise;
      });
      const controller = new AbortController();
      const work = f.service.answer(question, {
        mode: 'semantic',
        signal: controller.signal,
        timeoutMs: 100,
      });
      const rejected = expect(work).rejects.toMatchObject({
        code: interruption === 'abort' ? 'ABORTED' : 'TIMEOUT',
      });
      await tick();
      expect(f.checkReferences).toHaveBeenCalledOnce();
      if (interruption === 'abort') controller.abort();
      else await vi.advanceTimersByTimeAsync(100);
      await rejected;
      const other = new RagAnswerService(f.retrieval, options);
      await expect(
        other.answer(question, { mode: 'semantic' }),
      ).rejects.toMatchObject({ code: 'BUSY' });
      wait.resolve(rows());
      await tick();
      await expect(
        other.answer(question, { mode: 'semantic' }),
      ).rejects.toMatchObject({ code: 'BUSY' });
      idle.resolve();
      await f.service.whenIdle();
      expect(f.generate).not.toHaveBeenCalled();
      await other.close();
      await f.service.close();
    },
  );
});
