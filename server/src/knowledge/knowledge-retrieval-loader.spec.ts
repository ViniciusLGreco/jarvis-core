import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { resolve } from 'node:path';
import { EmbeddingError } from './embedding-contract.js';
import { KnowledgeRetrievalService } from './knowledge-retrieval.service.js';

const { createLocalE5 } = vi.hoisted(() => ({ createLocalE5: vi.fn() }));
vi.mock('./local-e5.js', () => ({ createLocalE5 }));

describe('default E5 loader error sanitization without native runtime or file access', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    createLocalE5.mockReset();
  });

  it.each(['INVALID_MODEL', 'PROVIDER_FAILED'] as const)(
    'preserves fixed initialization %s while exposing only MODEL_FAILED to the consumer',
    async (code) => {
      const logged = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => {});
      const semantic = { search: vi.fn() };
      const service = new KnowledgeRetrievalService(semantic);
      service.configureModel(resolve('not-read'));
      const error = new EmbeddingError(code);
      Object.assign(error, {
        message: 'PRIVATE_PATH',
        stack: 'PRIVATE_NATIVE_EXCEPTION',
      });
      createLocalE5.mockRejectedValue(error);
      await expect(service.search('Pergunta')).rejects.toMatchObject({
        code: 'MODEL_FAILED',
      });
      expect(logged).not.toHaveBeenCalled();
      expect(semantic.search).not.toHaveBeenCalled();
      await service.close();
    },
  );
  it('rejects unrecognized error codes without logging their contents', async () => {
    const logged = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    const service = new KnowledgeRetrievalService({ search: vi.fn() });
    service.configureModel(resolve('not-read'));
    createLocalE5.mockRejectedValue(
      Object.assign(new Error('PRIVATE_PATH'), { code: 'PRIVATE_CODE' }),
    );
    await expect(service.search('Pergunta')).rejects.toMatchObject({
      code: 'MODEL_FAILED',
    });
    expect(logged).not.toHaveBeenCalled();
    await service.close();
  });
  it('does not log initialization failure after cancellation', async () => {
    const logged = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    const service = new KnowledgeRetrievalService({ search: vi.fn() });
    service.configureModel(resolve('not-read'));
    const controller = new AbortController();
    createLocalE5.mockImplementation(async () => {
      controller.abort();
      throw new EmbeddingError('ABORTED');
    });
    await expect(
      service.search('Pergunta', { signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'ABORTED' });
    await service.whenIdle();
    expect(logged).not.toHaveBeenCalled();
    await service.close();
  });
});
