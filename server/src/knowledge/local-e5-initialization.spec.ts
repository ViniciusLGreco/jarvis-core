import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmbeddingError } from './embedding-contract.js';
import { KnowledgeRetrievalService } from './knowledge-retrieval.service.js';
import { createLocalE5, LOCAL_E5_ARTIFACTS } from './local-e5.js';

const mocks = vi.hoisted(() => ({
  readFile: vi.fn(),
  createSession: vi.fn(),
  tokenizer: vi.fn(),
}));
vi.mock('node:fs/promises', () => ({ readFile: mocks.readFile }));
vi.mock('node:crypto', () => ({
  // Artifact metadata is simulated; no large buffers or real weights are allocated.
  createHash: () => ({
    update: (buffer: { expectedHash: string }) => ({
      digest: () => buffer.expectedHash,
    }),
  }),
}));
vi.mock('@huggingface/tokenizers', () => ({
  Tokenizer: class {
    constructor() {
      mocks.tokenizer();
    }
  },
}));
vi.mock('onnxruntime-node', () => ({
  InferenceSession: { create: mocks.createSession },
  Tensor: class {},
}));

describe('E5 initialization memory boundaries without files, weights or native session', () => {
  beforeEach(() => {
    vi.spyOn(os, 'freemem').mockReturnValue(4 * 2 ** 30);
    mocks.readFile.mockImplementation(async (file: string) => {
      const artifact = LOCAL_E5_ARTIFACTS.find(
        (item) => path.basename(item.file) === path.basename(file),
      )!;
      return {
        length: artifact.bytes,
        expectedHash: artifact.sha256,
        toString: () =>
          artifact.file === 'config.json'
            ? JSON.stringify({
                model_type: 'bert',
                hidden_size: 384,
                max_position_embeddings: 512,
                vocab_size: 250_037,
              })
            : '{}',
      };
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('rejects below 3 GiB before any artifact access', async () => {
    vi.mocked(os.freemem).mockReturnValue(3 * 2 ** 30 - 1);
    await expect(createLocalE5('not-read')).rejects.toMatchObject({
      code: 'PROVIDER_FAILED',
    });
    expect(mocks.readFile).not.toHaveBeenCalled();
    expect(mocks.tokenizer).not.toHaveBeenCalled();
    expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it('can pass admission then fail the RAM guard after artifact/tokenizer initialization, before ONNX', async () => {
    vi.mocked(os.freemem)
      .mockReturnValueOnce(4 * 2 ** 30)
      .mockReturnValueOnce(3 * 2 ** 30 - 1);
    await expect(createLocalE5('synthetic-not-read')).rejects.toMatchObject({
      code: 'PROVIDER_FAILED',
    });
    expect(mocks.readFile).toHaveBeenCalledTimes(4);
    expect(mocks.tokenizer).toHaveBeenCalledTimes(1);
    expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it('can report INVALID_MODEL for native session creation failure even with accepted artifact metadata', async () => {
    mocks.createSession.mockRejectedValue(new Error('PRIVATE_NATIVE_CAUSE'));
    await expect(createLocalE5('synthetic-not-read')).rejects.toEqual(
      new EmbeddingError('INVALID_MODEL'),
    );
    expect(mocks.readFile).toHaveBeenCalledTimes(4);
    expect(mocks.tokenizer).toHaveBeenCalledTimes(1);
    expect(mocks.createSession).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      {
        executionProviders: ['cpu'],
        executionMode: 'sequential',
        intraOpNumThreads: 2,
        interOpNumThreads: 1,
        logSeverityLevel: 4,
      },
    );
  });

  it.each(['memory', 'native'] as const)(
    'maps %s initialization failure to MODEL_FAILED at the retrieval boundary',
    async (failure) => {
      if (failure === 'memory')
        vi.mocked(os.freemem)
          .mockReturnValueOnce(4 * 2 ** 30)
          .mockReturnValueOnce(3 * 2 ** 30 - 1);
      else
        mocks.createSession.mockRejectedValue(
          new Error('PRIVATE_NATIVE_CAUSE'),
        );
      const semantic = { search: vi.fn() };
      const service = new KnowledgeRetrievalService(
        semantic,
        async (directory, signal) => createLocalE5(directory, signal),
      );
      service.configureModel(path.resolve('synthetic-not-read'));
      await expect(service.search('Pergunta sintética')).rejects.toMatchObject({
        code: 'MODEL_FAILED',
      });
      expect(semantic.search).not.toHaveBeenCalled();
      await service.close();
    },
  );
});
