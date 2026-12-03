import 'reflect-metadata';
import { resolve } from 'node:path';
import { expect, it, vi } from 'vitest';
import { EmbeddingClient } from '../knowledge/embedding-client.js';
import { LOCAL_E5_MODEL } from '../knowledge/local-e5-profile.js';
import { KnowledgeRetrievalService } from '../knowledge/knowledge-retrieval.service.js';
import { LlmClient } from './llm-client.js';
import { prepareRagContext } from './rag-context.js';
import { SimulatedLlmProvider } from './simulated-llm.provider.js';

vi.mock('onnxruntime-node', () => {
  throw new Error('No native model allowed in foundation tests');
});

it('composes existing textual retrieval with context and explicit simulation, using offline adapters', async () => {
  const text = 'Evidência sintética.';
  const row = {
    knowledgeSourceId: '10000000-0000-4000-8000-000000000001',
    generationId: '20000000-0000-4000-8000-000000000001',
    sourceType: 'note' as const,
    index: 0,
    startOffset: 0,
    endOffset: text.length,
    text,
    similarity: 0.9,
  };
  const embedding = new EmbeddingClient(
    {
      model: LOCAL_E5_MODEL,
      embed: vi.fn().mockResolvedValue([1, ...Array<number>(383).fill(0)]),
    },
    {
      modelId: LOCAL_E5_MODEL.modelId,
      revision: LOCAL_E5_MODEL.tokenizerRevision,
      counting: 'exact',
      encode: vi
        .fn()
        .mockResolvedValue({ tokenIds: [0, 10, 2], truncated: false }),
    },
  );
  const search = vi.fn().mockResolvedValue([row]);
  const close = vi.fn().mockResolvedValue(undefined);
  const retrieval = new KnowledgeRetrievalService({ search }, async () => ({
    client: embedding,
    close,
  }));
  retrieval.configureModel(resolve('synthetic-model-not-read'));
  try {
    const question = 'Qual a evidência?';
    const matches = await retrieval.search(question);
    const prompt = prepareRagContext(question, matches, {
      maxContextBytes: 1_024,
      minSimilarity: 0.7,
    });
    const response = await new LlmClient(new SimulatedLlmProvider()).simulate({
      prompt,
      timeoutMs: 100,
    });
    expect(search).toHaveBeenCalledTimes(1);
    expect(prompt.context.excerpts[0].reference).toMatchObject({
      knowledgeSourceId: row.knowledgeSourceId,
      generationId: row.generationId,
      startOffset: 0,
      endOffset: text.length,
    });
    expect(response.purpose).toBe('simulation');
    expect(response.provider.execution).toBe('simulation');
    expect(response.text).not.toContain(text);
    expect(response.usage).toBeUndefined();
  } finally {
    await retrieval.close();
  }
  expect(close).toHaveBeenCalledTimes(1);
});
