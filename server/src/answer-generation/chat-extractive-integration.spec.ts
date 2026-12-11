import 'reflect-metadata';
import { Logger, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { DataSource } from 'typeorm';
import {
  ApiAuthModule,
  E2E_API_AUTHORIZATION,
} from '../auth/api-auth.module.js';
import { configureHttpApp } from '../http-setup.js';
import { EmbeddingClient } from '../knowledge/embedding-client.js';
import { EmbeddingError } from '../knowledge/embedding-contract.js';
import { INDEXING_LIMITS } from '../knowledge/knowledge-indexing.service.js';
import {
  KnowledgeRetrievalService,
  type RetrievalModelLoader,
} from '../knowledge/knowledge-retrieval.service.js';
import { KnowledgeSemanticSearchService } from '../knowledge/knowledge-semantic-search.service.js';
import { LOCAL_E5_MODEL } from '../knowledge/local-e5-profile.js';
import { chunkKnowledgeText } from '../knowledge/text-chunker.js';
import { ChatController } from './chat.controller.js';
import { GenerationError } from './llm-contract.js';
import { OllamaLlmProvider } from './ollama-llm.provider.js';
import { RagAnswerService } from './rag-answer.service.js';

vi.mock('onnxruntime-node', () => {
  throw new Error('Native runtime forbidden in extractive contract tests');
});

// Exercise the installed pg text decoders, without a connection or datasource init.
const { types } = createRequire(import.meta.url)('pg') as {
  types: {
    builtins: Record<'INT4' | 'FLOAT8' | 'UUID' | 'TEXT', number>;
    getTypeParser(oid: number): (value: string) => unknown;
  };
};
const decode = (type: keyof typeof types.builtins, value: string | number) =>
  types.getTypeParser(types.builtins[type])(String(value));
const id = 'ca0ebf1d-1f31-4c42-8888-b2c47f5de981';
const generation = 'c919fd9a-c20a-4b0d-bc99-f9191d4e2e79';
const question = 'O que é um Design System?';
const content =
  '# Design System\r\n' +
  'Design System: componentes, padrões e documentação acessível 😀.\r\n'.repeat(
    12,
  );
function databaseRows(source = content) {
  return chunkKnowledgeText(
    { knowledgeSourceId: id, content: source },
    {
      maxChunkSize: INDEXING_LIMITS.maxChunkSize,
      overlap: INDEXING_LIMITS.overlap,
    },
  ).map((chunk) => ({
    knowledgeSourceId: decode('UUID', id),
    generationId: decode('UUID', generation),
    sourceType: decode('TEXT', 'document'),
    index: decode('INT4', chunk.index),
    startOffset: decode('INT4', chunk.startOffset),
    endOffset: decode('INT4', chunk.endOffset),
    text: decode('TEXT', chunk.text),
    similarity: decode('FLOAT8', '0.8912345678901234'),
  }));
}
function fixture() {
  const embed = vi
    .fn()
    .mockResolvedValue(
      Array.from({ length: 384 }, (_, index) => (index === 0 ? 1 : 0)),
    );
  const client = new EmbeddingClient(
    { model: LOCAL_E5_MODEL, embed },
    {
      modelId: LOCAL_E5_MODEL.modelId,
      revision: LOCAL_E5_MODEL.tokenizerRevision,
      counting: 'exact',
      encode: vi
        .fn()
        .mockResolvedValue({ tokenIds: [0, 10, 2], truncated: false }),
    },
  );
  const load = vi
    .fn<RetrievalModelLoader>()
    .mockResolvedValue({ client, close: vi.fn().mockResolvedValue(undefined) });
  const query = vi.fn().mockImplementation(async (sql: string) =>
    sql.includes('FROM unnest')
      ? [
          {
            knowledgeSourceId: decode('UUID', id),
            generationId: decode('UUID', generation),
          },
        ]
      : [databaseRows()[1]],
  );
  const semantic = new KnowledgeSemanticSearchService({
    query,
  } as unknown as DataSource);
  const retrieval = new KnowledgeRetrievalService(semantic, load);
  retrieval.configureModel(resolve('synthetic-model-not-read'));
  const rag = new RagAnswerService(retrieval, {
    maxContextBytes: 2048,
    minSimilarity: 0.7,
  });
  const generate = vi
    .spyOn(OllamaLlmProvider.prototype, 'generate')
    .mockRejectedValue(new Error('LLM forbidden'));
  return { rag, retrieval, semantic, client, embed, load, query, generate };
}

describe('extractive HTTP contracts with production chunking and pg decoders (no database/model)', () => {
  let app: INestApplication<App> | undefined;
  let f: ReturnType<typeof fixture>;
  let authorization: string;
  let logged: ReturnType<typeof vi.spyOn>;
  async function start() {
    f = fixture();
    logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const module = await Test.createTestingModule({
      imports: [ApiAuthModule.forE2e()],
      controllers: [ChatController],
      providers: [{ provide: RagAnswerService, useValue: f.rag }],
    }).compile();
    authorization = module.get<string>(E2E_API_AUTHORIZATION);
    app = module.createNestApplication<INestApplication<App>>({
      logger: false,
    });
    configureHttpApp(app);
    await app.listen(0, '127.0.0.1');
  }
  const post = (text = question) =>
    request(app!.getHttpServer())
      .post('/api/v1/chat/answers')
      .set('Authorization', authorization)
      .send({ question: text, mode: 'extractive' });
  afterEach(async () => {
    await app?.close();
    await f?.retrieval.close();
    expect(f?.generate).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('accepts pg-decoded int4/float8/UUID/text, preserving a real middle chunk and UTF-16 offsets', async () => {
    await start();
    const row = databaseRows()[1]!;
    expect(row.index).toBe(1);
    expect(typeof row.similarity).toBe('number');
    const response = await post();
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: 'extractive',
      support: 'unverified',
      consistency: 'unchanged',
      evidence: [
        {
          reference: {
            knowledgeSourceId: id,
            generationId: generation,
            index: row.index,
            startOffset: row.startOffset,
            endOffset: row.endOffset,
          },
          text: content.slice(
            row.startOffset as number,
            row.endOffset as number,
          ),
        },
      ],
    });
    expect(f.query).toHaveBeenCalledTimes(2);
    expect(logged).not.toHaveBeenCalled();
  });
  it.each([question, 'o que você sabe sobre design system?'])(
    'handles ranked, overlapping production chunks without 502: %s',
    async (text) => {
      await start();
      const ranked = databaseRows().reverse().slice(0, 5);
      f.query.mockImplementation(async (sql: string) =>
        sql.includes('FROM unnest') ? [] : ranked,
      );
      const response = await post(text);
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        status: 'abstained',
        support: 'unverified',
      });
      expect(logged).not.toHaveBeenCalled();
    },
  );
  it('demonstrates a context 502 for a control character accepted by the chunker and semantic boundary', async () => {
    await start();
    const rows = databaseRows('Design System: componentes\u000c e padrões.');
    f.query.mockResolvedValue(rows);
    const response = await post();
    expect(response.status).toBe(502);
    expect(response.body).toEqual({ error: 'CHAT_FAILED' });
    expect(logged).not.toHaveBeenCalled();
    expect(f.query).toHaveBeenCalledTimes(1);
  });
  it.each(['startOffset', 'endOffset', 'index', 'similarity'] as const)(
    'rejects unexpected string %s instead of silently coercing provenance',
    async (field) => {
      await start();
      const row = databaseRows()[1]!;
      f.query.mockResolvedValue([{ ...row, [field]: String(row[field]) }]);
      expect((await post()).status).toBe(502);
      expect(logged).not.toHaveBeenCalled();
    },
  );
  it.each(['retrieval', 'verification'] as const)(
    'sanitizes simulated SQL failure at %s',
    async (phase) => {
      await start();
      f.query.mockImplementation(async (sql: string) => {
        if ((phase === 'verification') === sql.includes('FROM unnest'))
          throw new Error('PRIVATE_SQL_AND_PARAMETERS');
        return [databaseRows()[1]];
      });
      const response = await post();
      expect(response.status).toBe(502);
      expect(response.body).toEqual({ error: 'CHAT_FAILED' });
      expect(logged).not.toHaveBeenCalled();
    },
  );
  it.each(['model', 'embedding'] as const)(
    'sanitizes %s failure without logging the native cause',
    async (phase) => {
      await start();
      if (phase === 'model')
        f.load.mockRejectedValue(new Error('PRIVATE_MODEL_PATH'));
      else f.embed.mockRejectedValue(new Error('PRIVATE_NATIVE_ERROR'));
      expect((await post()).body).toEqual({ error: 'CHAT_FAILED' });
      expect(logged).not.toHaveBeenCalled();
      expect(f.query).not.toHaveBeenCalled();
    },
  );
  it('withholds stale evidence as an explicit abstention, without converting SQL failure to abstention', async () => {
    await start();
    f.query.mockImplementation(async (sql: string) =>
      sql.includes('FROM unnest') ? [] : [databaseRows()[1]],
    );
    const response = await post();
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: 'abstained',
      support: 'unverified',
      reason: 'stale_evidence',
    });
    expect(logged).not.toHaveBeenCalled();
  });
  it('does not interpolate a forged exception code, raw text or stack into diagnostics or HTTP', async () => {
    await start();
    const error = new GenerationError('INVALID_CONTEXT');
    Object.assign(error, {
      code: 'PRIVATE_DOCUMENT_VECTOR_TOKEN',
      stack: 'PRIVATE_STACK',
    });
    vi.spyOn(f.retrieval, 'search').mockRejectedValue(error);
    const response = await post();
    expect(response.status).toBe(502);
    expect(response.body).toEqual({ error: 'CHAT_FAILED' });
    expect(logged).not.toHaveBeenCalled();
  });
  it('rejects invalid public output with a sanitized 502', async () => {
    await start();
    vi.spyOn(f.rag, 'answer').mockResolvedValue({
      status: 'extractive',
      support: 'unverified',
      consistency: 'unchanged',
      evidence: [
        {
          text: 'PRIVATE_DOCUMENT',
          reference: {
            knowledgeSourceId: id,
            generationId: generation,
            index: 0,
            startOffset: 0,
            endOffset: 1,
          },
        },
      ],
    });
    const response = await post();
    expect(response.status).toBe(502);
    expect(response.body).toEqual({ error: 'CHAT_FAILED' });
    expect(logged).not.toHaveBeenCalled();
  });
  it('keeps embedding timeout as 504 rather than 502', async () => {
    await start();
    vi.spyOn(f.client, 'embedQuery').mockRejectedValue(
      new EmbeddingError('TIMEOUT'),
    );
    const response = await post();
    expect(response.status).toBe(504);
    expect(response.body).toEqual({ error: 'CHAT_TIMEOUT' });
    expect(logged).not.toHaveBeenCalled();
  });
});
