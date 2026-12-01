import { vi } from 'vitest';
import type { DataSource, EntityManager } from 'typeorm';
import {
  KnowledgeEmbeddingsService,
  knowledgeContentHash,
} from '../../src/knowledge/knowledge-embeddings.service.js';
import { LOCAL_E5_MODEL } from '../../src/knowledge/local-e5-profile.js';
import type { KnowledgeTextChunk } from '../../src/knowledge/text-chunker.js';

export const sourceId = 'f591de02-c859-466a-882d-ce37f2dc78af';
export const vector = () => [1, ...Array<number>(383).fill(0)];
export const batchFor = (chunks: KnowledgeTextChunk[]) =>
  chunks.map((chunk) => ({
    chunk,
    embedding: {
      model: LOCAL_E5_MODEL,
      kind: 'document',
      tokenCount: 8,
      vector: vector(),
    },
  }));

interface Source {
  id: string;
  content: string;
  sourceRevision: string;
  deleted: boolean;
}
interface Generation {
  id: string;
  knowledgeSourceId: string;
  sourceRevision: string;
  sourceHash: string;
  modelId: string;
  modelRevision: string;
  tokenizerRevision: string;
  preprocessingVersion: string;
  dimensions: number;
  maxInputTokens: number;
  chunkingVersion: string;
  chunkingRuntime: string;
  maxChunkSize: number;
  overlap: number;
  expectedChunks: number;
  state: string;
}
interface StoredChunk {
  generationId: string;
  index: number;
  startOffset: number;
  endOffset: number;
  text: string;
  contentHash: string;
  tokenCount: number;
  embedding: string;
}
interface State {
  source: Source | undefined;
  generations: Generation[];
  chunks: StoredChunk[];
}

/** Transactional in-memory fixture. It does NOT execute PostgreSQL or its triggers. */
export function fixture(content = 'Ação 😀 e informação em português.') {
  let state: State = {
    source: {
      id: sourceId,
      content,
      sourceRevision: '2026-11-28T12:00:00.123456Z',
      deleted: false,
    },
    generations: [],
    chunks: [],
  };
  let tail = Promise.resolve();
  let inTransaction = false;
  let failTag = '';
  let onChunk: (() => Promise<void>) | undefined;
  const calls: { tag: string; sql: string; parameters: unknown[] }[] = [];
  const query = async (working: State, sql: string, p: unknown[] = []) => {
    const tag = /embeddings:(\w+)/.exec(sql)?.[1] ?? '';
    calls.push({ tag, sql, parameters: p });
    if (tag === failTag)
      throw new Error(
        'Sensitive database error: synthetic content and parameters',
      );
    const generation = working.generations.find((g) => g.id === p[0]);
    switch (tag) {
      case 'pending': {
        // Models discovery metadata only; it does not execute the PostgreSQL query.
        const source = working.source;
        if (
          !source ||
          source.deleted ||
          (typeof p[0] === 'string' && source.id <= p[0])
        )
          return [];
        const valid = working.generations.some(
          (g) =>
            g.knowledgeSourceId === source.id &&
            g.state === 'published' &&
            g.sourceRevision === source.sourceRevision &&
            g.sourceHash === knowledgeContentHash(source.content) &&
            [
              g.modelId,
              g.modelRevision,
              g.tokenizerRevision,
              g.preprocessingVersion,
              g.dimensions,
              g.maxInputTokens,
              g.chunkingVersion,
              g.chunkingRuntime,
              g.maxChunkSize,
              g.overlap,
            ].every((value, index) => value === p[index + 1]),
        );
        return valid ? [] : [{ id: source.id }];
      }
      case 'source':
        return working.source?.id === p[0] ? [working.source] : [];
      case 'lookup':
        return generation
          ? [{ knowledgeSourceId: generation.knowledgeSourceId }]
          : [];
      case 'generation':
        return generation ? [generation] : [];
      case 'prepare': {
        const keys = [
          'id',
          'knowledgeSourceId',
          'sourceRevision',
          'sourceHash',
          'modelId',
          'modelRevision',
          'tokenizerRevision',
          'preprocessingVersion',
          'dimensions',
          'maxInputTokens',
          'chunkingVersion',
          'chunkingRuntime',
          'maxChunkSize',
          'overlap',
          'expectedChunks',
        ];
        working.generations.push({
          ...Object.fromEntries(keys.map((key, i) => [key, p[i]])),
          state: 'preparing',
        } as Generation);
        return [];
      }
      case 'chunk': {
        const keys = [
          'generationId',
          'index',
          'startOffset',
          'endOffset',
          'text',
          'contentHash',
          'tokenCount',
          'embedding',
        ];
        working.chunks.push(
          Object.fromEntries(
            keys.map((key, i) => [key, p[i]]),
          ) as unknown as StoredChunk,
        );
        await onChunk?.();
        return [];
      }
      case 'supersede':
        working.generations
          .filter(
            (g) =>
              g.knowledgeSourceId === p[0] &&
              g.id !== p[1] &&
              g.state !== 'invalidated',
          )
          .forEach((g) => {
            g.state = 'invalidated';
          });
        return [];
      case 'publish':
        if (generation) generation.state = 'published';
        return [];
      case 'invalidate':
        if (generation) generation.state = 'invalidated';
        return [];
      case 'read':
        return working.chunks
          .flatMap((chunk) => {
            const g = working.generations.find(
              (entry) => entry.id === chunk.generationId,
            );
            const s = working.source;
            if (
              !g ||
              !s ||
              g.knowledgeSourceId !== p[0] ||
              g.state !== 'published' ||
              s.deleted ||
              g.sourceRevision !== s.sourceRevision ||
              g.sourceHash !== knowledgeContentHash(s.content)
            )
              return [];
            return [{ ...g, ...chunk }];
          })
          .sort((a, b) => a.index - b.index);
      default:
        throw new Error('Unexpected SQL in fixture');
    }
  };
  const dataSource = {
    query: vi.fn((sql: string, p: unknown[]) => query(state, sql, p)),
    transaction: vi.fn(
      async (operation: (manager: EntityManager) => Promise<unknown>) => {
        const previous = tail;
        let unlock!: () => void;
        tail = new Promise<void>((resolve) => {
          unlock = resolve;
        });
        await previous;
        inTransaction = true;
        const snapshot = structuredClone(state);
        try {
          const result = await operation({
            query: (sql: string, p: unknown[]) => query(snapshot, sql, p),
          } as EntityManager);
          state = snapshot;
          return result;
        } finally {
          inTransaction = false;
          unlock();
        }
      },
    ),
  };
  return {
    service: new KnowledgeEmbeddingsService(
      dataSource as unknown as DataSource,
    ),
    calls,
    inTransaction: () => inTransaction,
    state: () => state,
    fail: (tag: string) => {
      failTag = tag;
    },
    onChunk: (callback: () => Promise<void>) => {
      onChunk = callback;
    },
    // Emulates the intended source trigger; actual trigger execution remains pending.
    changeSource: (change: Partial<Source>) => {
      if (state.source) Object.assign(state.source, change);
      state.generations.forEach((g) => {
        g.state = 'invalidated';
      });
    },
  };
}
