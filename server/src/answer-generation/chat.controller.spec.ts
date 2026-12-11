import { type INestApplication, type LoggerService } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { App } from 'supertest/types.js';
import request from 'supertest';
import { request as httpRequest } from 'node:http';
import { setTimeout as pause } from 'node:timers/promises';
import {
  ApiAuthModule,
  E2E_API_AUTHORIZATION,
} from '../auth/api-auth.module.js';
import { configureHttpApp } from '../http-setup.js';
import { ChatController } from './chat.controller.js';
import { createChatRag } from './answer-generation.module.js';
import { RagAnswerError, RagAnswerService } from './rag-answer.service.js';
import { prepareRagContext } from './rag-context.js';
import { assessAnswerReferences } from './answer-references.js';
import { environmentSchema } from '../config/env.schema.js';
import type { KnowledgeRetrievalService } from '../knowledge/knowledge-retrieval.service.js';

const id = '10000000-0000-4000-8000-000000000001';
const generation = '20000000-0000-4000-8000-000000000001';
const prompt = prepareRagContext(
  'Pergunta sintética',
  [
    {
      knowledgeSourceId: id,
      generationId: generation,
      index: 0,
      startOffset: 0,
      endOffset: 4,
      sourceType: 'note',
      text: 'LUME',
      similarity: 0.9,
    },
  ],
  { maxContextBytes: 2048, minSimilarity: 0.7 },
);
function result(
  status: 'generated' | 'incomplete' | 'refused' = 'generated',
  text = 'LUME [R1]',
) {
  return {
    status,
    text,
    completion:
      status === 'generated'
        ? 'completed'
        : status === 'incomplete'
          ? 'output_limit'
          : 'refused',
    provider: {
      providerId: 'ollama-local',
      modelId: 'hidden-model:tag',
      execution: 'local',
    },
    purpose: 'production',
    usage: { inputTokens: 10, outputTokens: 8 },
    references: assessAnswerReferences(text, prompt),
  };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
describe('authenticated chat HTTP (mocked RAG, no database/models)', () => {
  let app: INestApplication<App> | undefined;
  let authorization: string;
  const answer = vi.fn();
  let logs: unknown[][];
  async function start(rag: unknown = { answer }) {
    const module = await Test.createTestingModule({
      imports: [ApiAuthModule.forE2e()],
      controllers: [ChatController],
      providers: [{ provide: RagAnswerService, useValue: rag }],
    }).compile();
    authorization = module.get<string>(E2E_API_AUTHORIZATION);
    logs = [];
    const logger: LoggerService = {
      log: (...x: unknown[]) => logs.push(x),
      warn: (...x: unknown[]) => logs.push(x),
      error: (...x: unknown[]) => logs.push(x),
    };
    app = module.createNestApplication<INestApplication<App>>({ logger });
    configureHttpApp(app);
    await app.listen(0, '127.0.0.1');
  }
  const post = (body: object = { question: 'Pergunta sintética' }) =>
    request(app!.getHttpServer())
      .post('/api/v1/chat/answers')
      .set('Authorization', authorization)
      .send(body);
  beforeEach(() => {
    answer.mockReset();
    answer.mockResolvedValue(result());
  });
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('denies missing/invalid bearer before touching knowledge, and allows the owner', async () => {
    await start();
    for (const token of ['', 'Basic x', 'Bearer ' + 'x'.repeat(43)]) {
      const response = await request(app!.getHttpServer())
        .post('/api/v1/chat/answers')
        .set('Authorization', token)
        .send({ question: 'private question' });
      expect(response.status).toBe(401);
      expect(response.headers['www-authenticate']).toBe('Bearer');
      expect(response.text).not.toContain('private question');
    }
    expect(answer).not.toHaveBeenCalled();
    const response = await post();
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toEqual({
      status: 'generated',
      text: 'LUME [R1]',
      completion: 'completed',
      usage: { inputTokens: 10, outputTokens: 8 },
      references: result().references,
    });
    expect(response.text).not.toMatch(/provider|hidden-model|purpose/);
    expect(answer.mock.calls[0]?.[1]).toEqual({
      limit: 5,
      timeoutMs: 60_000,
      signal: expect.any(AbortSignal),
      settings: { temperature: 0, maxOutputTokens: 256 },
    });
  });
  it.each([
    {},
    { question: '' },
    { question: ' ' },
    { question: 7 },
    { question: 'x'.repeat(4097) },
    { question: '\0private' },
    { question: '\ud800' },
    { question: 'valid', provider: 'remote' },
    { question: 'valid', timeoutMs: 999999 },
  ])(
    'rejects invalid questions/options without exposing input: %j',
    async (body) => {
      await start();
      const response = await post(body);
      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: 'CHAT_INVALID_QUESTION' });
      expect(answer).not.toHaveBeenCalled();
    },
  );
  it('accepts the existing 4096-character question limit without normalization', async () => {
    await start();
    await post({ question: ' x' + 'x'.repeat(4094) }).expect(200);
    expect(answer.mock.calls[0]?.[0]).toHaveLength(4096);
  });
  it.each(['extractive', 'abstained'] as const)(
    'authenticates and projects the explicit %s state without LLM metadata',
    async (status) => {
      const value =
        status === 'extractive'
          ? {
              status,
              support: 'unverified',
              evidence: prompt.context.excerpts,
              consistency: 'unchanged',
            }
          : { status, support: 'unverified', reason: 'stale_evidence' };
      answer.mockResolvedValue({
        ...value,
        provider: { modelId: 'PRIVATE_MODEL' },
        purpose: 'production',
      });
      await start();
      const body = { question: 'SETOR-1?', mode: 'extractive' };
      await request(app!.getHttpServer())
        .post('/api/v1/chat/answers')
        .send(body)
        .expect(401);
      expect(answer).not.toHaveBeenCalled();
      const response = await post(body).expect(200);
      expect(response.body).toEqual(value);
      expect(response.text).not.toMatch(
        /PRIVATE_MODEL|provider|purpose|usage|cited|provided/,
      );
      expect(answer.mock.calls[0][1].mode).toBe('extractive');
    },
  );
  it.each(['generated', 'remote', null, 1])(
    'rejects arbitrary mode %j',
    async (mode) => {
      await start();
      await post({ question: 'SETOR-1?', mode }).expect(400);
      expect(answer).not.toHaveBeenCalled();
    },
  );
  it('refuses a legacy generated result for an explicit extractive request', async () => {
    await start();
    await post({ question: 'SETOR-1?', mode: 'extractive' }).expect(502);
    expect(answer).toHaveBeenCalledTimes(1);
  });
  it.each([
    {
      status: 'extractive',
      support: 'unverified',
      evidence: [],
      consistency: 'unchanged',
    },
    {
      status: 'extractive',
      support: 'verified',
      evidence: prompt.context.excerpts,
      consistency: 'unchanged',
    },
    {
      status: 'extractive',
      support: 'unverified',
      evidence: prompt.context.excerpts,
      consistency: 'stale',
    },
    {
      status: 'extractive',
      support: 'unverified',
      evidence: [{ ...prompt.context.excerpts[0], text: 'longer' }],
      consistency: 'unchanged',
    },
    {
      status: 'abstained',
      support: 'unverified',
      reason: 'PRIVATE_DIAGNOSTIC',
    },
  ])(
    'sanitizes malformed extraction results without delivering evidence',
    async (value) => {
      answer.mockResolvedValue(value);
      await start();
      const response = await post({
        question: 'SETOR-1?',
        mode: 'extractive',
      }).expect(502);
      expect(response.body).toEqual({ error: 'CHAT_FAILED' });
    },
  );
  it.each(['generated', 'incomplete', 'refused'] as const)(
    'preserves %s and original text without adding citations',
    async (status) => {
      answer.mockResolvedValue(
        result(status, '<script>synthetic</script>\nLUME'),
      );
      await start();
      const response = await post();
      expect(response.status).toBe(200);
      expect(response.body.status).toBe(status);
      expect(response.body.text).toBe('<script>synthetic</script>\nLUME');
      expect(response.body.references).toEqual(
        result(status, 'LUME').references,
      );
      expect(response.body.references.status).toBe('missing');
      expect(response.body.references.coverage.uncited).toEqual(
        prompt.context.excerpts.map((x) => ({
          citationId: 'R1',
          reference: x.reference,
        })),
      );
      expect(response.body.references.support).toBe('unverified');
    },
  );
  it('returns no evidence without fabricating text or usage', async () => {
    const empty = prepareRagContext('Pergunta', [], {
      maxContextBytes: 2048,
      minSimilarity: 0.7,
    });
    const value = {
      status: 'no_evidence',
      references: assessAnswerReferences('Sem evidência', empty),
    };
    answer.mockResolvedValue(value);
    await start();
    expect((await post()).body).toEqual(value);
  });
  it('projects final stale metadata without changing the original text or references', async () => {
    const original = result('incomplete');
    const references = {
      ...original.references,
      consistency: {
        status: 'stale',
        invalidated: original.references.provided,
      },
    };
    answer.mockResolvedValue({ ...original, references });
    await start();
    const response = await post();
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      status: 'incomplete',
      text: original.text,
      references,
    });
    expect(response.body).not.toHaveProperty('provider');
    expect(response.body).not.toHaveProperty('purpose');
  });
  it('rejects a final invalidation with identities or offsets outside the provided snapshot', async () => {
    const original = result();
    answer.mockResolvedValue({
      ...original,
      references: {
        ...original.references,
        consistency: {
          status: 'stale',
          invalidated: original.references.provided.map((item) => ({
            ...item,
            reference: { ...item.reference, startOffset: 1 },
          })),
        },
      },
    });
    await start();
    const response = await post();
    expect(response.status).toBe(502);
    expect(response.body).toEqual({ error: 'CHAT_FAILED' });
  });
  it.each([
    ['TIMEOUT', 504, 'CHAT_TIMEOUT'],
    ['ABORTED', 409, 'CHAT_CANCELLED'],
    ['BUSY', 429, 'CHAT_BUSY'],
    ['CLOSED', 503, 'CHAT_UNAVAILABLE'],
    ['DRAIN_FAILED', 503, 'CHAT_UNAVAILABLE'],
    ['UNAVAILABLE', 503, 'CHAT_UNAVAILABLE'],
    ['LLM_FAILED', 502, 'CHAT_FAILED'],
    ['VERIFICATION_FAILED', 502, 'CHAT_FAILED'],
  ] as const)('sanitizes %s', async (code, status, error) => {
    answer.mockRejectedValue(new RagAnswerError(code));
    await start();
    const response = await post();
    expect(response.status).toBe(status);
    expect(response.body).toEqual({ error });
    expect(JSON.stringify(logs)).not.toContain('Pergunta sintética');
  });
  it('does not leak arbitrary causes, stack, configuration or invalid output', async () => {
    await start();
    answer.mockRejectedValue(new Error('SENSITIVE_MODEL_PATH_AND_CONTEXT'));
    expect((await post()).body).toEqual({ error: 'CHAT_FAILED' });
    answer.mockResolvedValue({
      ...result(),
      references: { support: 'verified' },
    });
    expect((await post()).body).toEqual({ error: 'CHAT_FAILED' });
    expect(JSON.stringify(logs)).not.toMatch(
      /SENSITIVE_MODEL|Pergunta sintética/,
    );
  });
  it('keeps an unconfigured endpoint authenticated and unavailable without inference', async () => {
    await start(null);
    const response = await post();
    expect(response.status).toBe(503);
    expect(response.body).toEqual({ error: 'CHAT_UNAVAILABLE' });
  });
  it('keeps vetoed lexical evidence out of HTTP and logs', async () => {
    const text = 'Design System: seus componentes PRIVATE_DOCUMENT.';
    const retrieval = {
      search: vi.fn().mockResolvedValue([
        {
          knowledgeSourceId: id,
          generationId: generation,
          sourceType: 'document',
          index: 0,
          startOffset: 0,
          endOffset: text.length,
          text,
          similarity: 0.9,
        },
      ]),
      checkReferences: vi.fn(),
      whenIdle: vi.fn().mockResolvedValue(undefined),
    };
    const rag = new RagAnswerService(retrieval, {
      maxContextBytes: 2048,
      minSimilarity: 0.7,
    });
    await start(rag);
    const response = await post({
      question: 'O que é um Design System?',
      mode: 'extractive',
    });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: 'abstained',
      support: 'unverified',
      reason: 'ambiguous_scope',
    });
    expect(retrieval.search).toHaveBeenCalledTimes(1);
    expect(retrieval.checkReferences).not.toHaveBeenCalled();
    expect(response.text + JSON.stringify(logs)).not.toContain(
      'PRIVATE_DOCUMENT',
    );
    expect(response.text + JSON.stringify(logs)).not.toContain('componentes');
    expect(response.text + JSON.stringify(logs)).not.toContain(id);
  });
  it('serves natural extractive requests with E5 only and keeps generation unavailable', async () => {
    const text = 'Um Design System reúne componentes de interface.';
    const row = {
      knowledgeSourceId: id,
      generationId: generation,
      index: 1,
      startOffset: 100,
      endOffset: 100 + text.length,
      text,
      sourceType: 'document',
      similarity: 0.9,
    };
    const retrieval = {
      search: vi.fn().mockResolvedValue([row]),
      checkReferences: vi
        .fn()
        .mockResolvedValue([
          { knowledgeSourceId: id, generationId: generation },
        ]),
      whenIdle: vi.fn().mockResolvedValue(undefined),
    };
    const rag = createChatRag(
      new ConfigService({ KNOWLEDGE_E5_MODEL_DIRECTORY: 'unit' }),
      retrieval as unknown as KnowledgeRetrievalService,
    );
    await start(rag);
    const unavailable = await post({ question: 'O que é um Design System?' });
    expect(unavailable.status).toBe(503);
    expect(unavailable.body).toEqual({ error: 'CHAT_UNAVAILABLE' });
    expect(retrieval.search).not.toHaveBeenCalled();
    const response = await post({
      question: 'O que é um Design System?',
      mode: 'extractive',
    });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: 'extractive',
      support: 'unverified',
      consistency: 'unchanged',
      evidence: [
        {
          text,
          reference: {
            knowledgeSourceId: id,
            generationId: generation,
            index: 1,
            startOffset: 100,
            endOffset: 100 + text.length,
          },
        },
      ],
    });
    expect(retrieval.checkReferences).toHaveBeenCalledTimes(1);
  });
  it('disconnect aborts RAG and existing admission remains closed until actual retrieval drains', async () => {
    const work = deferred<never[]>(),
      entered = deferred<void>();
    let retrievalSignal: AbortSignal | undefined;
    const retrieval = {
      checkReferences: vi.fn(),
      search: vi.fn((_question: unknown, options: { signal: AbortSignal }) => {
        retrievalSignal = options.signal;
        entered.resolve();
        return work.promise;
      }),
      whenIdle: () => work.promise.then(() => {}),
    };
    const rag = new RagAnswerService(retrieval, {
      ollama: {
        model: 'synthetic:tag',
        contextWindowTokens: 2048,
        maxPromptBytes: 4096,
      },
      maxContextBytes: 2048,
      minSimilarity: 0.7,
    });
    await start(rag);
    const address = new URL(await app!.getUrl());
    const req = httpRequest({
      host: '127.0.0.1',
      port: Number(address.port),
      path: '/api/v1/chat/answers',
      method: 'POST',
      headers: {
        Authorization: authorization,
        'Content-Type': 'application/json',
      },
    });
    req.on('error', () => {});
    req.end(JSON.stringify({ question: 'First request' }));
    await entered.promise;
    expect((await post()).body).toEqual({ error: 'CHAT_BUSY' });
    req.destroy();
    await pause(20);
    expect(retrievalSignal?.aborted).toBe(true);
    expect((await post()).body).toEqual({ error: 'CHAT_BUSY' });
    work.resolve([]);
    await rag.whenIdle();
    expect((await post()).body.status).toBe('no_evidence');
    await rag.close();
  });
});

describe('chat composition opt-in', () => {
  const search = vi.fn();
  const retrieval = {
    search,
    checkReferences: vi.fn(),
    whenIdle: vi.fn(),
  } as unknown as KnowledgeRetrievalService;
  it('remains disabled without E5 and enables extraction independently of Ollama', async () => {
    expect(createChatRag(new ConfigService(), retrieval)).toBeNull();
    expect(
      createChatRag(
        new ConfigService({ CHAT_OLLAMA_MODEL: 'synthetic:tag' }),
        retrieval,
      ),
    ).toBeNull();
    const extractive = createChatRag(
      new ConfigService({ KNOWLEDGE_E5_MODEL_DIRECTORY: 'unit' }),
      retrieval,
    );
    expect(extractive).toBeInstanceOf(RagAnswerService);
    await expect(extractive!.answer('Pergunta')).rejects.toMatchObject({
      code: 'UNAVAILABLE',
    });
    const rag = createChatRag(
      new ConfigService({
        CHAT_OLLAMA_MODEL: 'synthetic:tag',
        KNOWLEDGE_E5_MODEL_DIRECTORY: 'unit',
      }),
      retrieval,
    );
    expect(rag).toBeInstanceOf(RagAnswerService);
    expect(search).not.toHaveBeenCalled();
    await rag?.close();
    await extractive?.close();
  });
  it.each([
    'model',
    'https://remote/model:tag',
    'name:cloud',
    'name:local',
    '*',
    '',
  ])('rejects invalid runtime model configuration %s', (model) => {
    expect(
      environmentSchema.shape.CHAT_OLLAMA_MODEL.safeParse(model).success,
    ).toBe(false);
  });
});
