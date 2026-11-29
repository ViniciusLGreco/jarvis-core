import {
  Inject,
  Injectable,
  Optional,
  type OnModuleDestroy,
} from '@nestjs/common';
import { isAbsolute, resolve } from 'node:path';
import { z } from 'zod';
import type { EmbeddingClient } from './embedding-client.js';
import { EmbeddingError } from './embedding-contract.js';
import { KNOWLEDGE_SOURCE_TYPES } from './entities/knowledge-source.entity.js';
import {
  KnowledgeSemanticSearchService,
  SemanticSearchError,
  type SemanticKnowledgeMatch,
} from './knowledge-semantic-search.service.js';

export const MAX_RETRIEVAL_QUESTION_LENGTH = 4_096;
const questionSchema = z
  .string()
  .min(1)
  .max(MAX_RETRIEVAL_QUESTION_LENGTH)
  .refine((text) => text.trim().length > 0)
  .refine(
    (text) =>
      // oxlint-disable-next-line no-control-regex -- Reject binary controls in external questions.
      !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text) &&
      !/[\uD800-\uDFFF]/u.test(text),
  );
const optionsSchema = z.strictObject({
  limit: z.int().min(1).max(20).default(10),
  sourceType: z.enum(KNOWLEDGE_SOURCE_TYPES).optional(),
  timeoutMs: z.int().min(1).max(60_000).default(10_000),
  signal: z.instanceof(AbortSignal).optional(),
});
const directorySchema = z
  .string()
  .min(1)
  .max(4_096)
  .refine((directory) => !directory.includes('\0') && isAbsolute(directory));

export interface RetrievalQueryModel {
  readonly client: Pick<EmbeddingClient, 'embedQuery'>;
  close(): Promise<void>;
}
export type RetrievalModelLoader = (
  directory: string,
  signal: AbortSignal,
) => Promise<RetrievalQueryModel>;
export const RETRIEVAL_MODEL_LOADER = Symbol('retrieval-model-loader');
const loadLocalModel: RetrievalModelLoader = async (directory, signal) => {
  const { createLocalE5 } = await import('./local-e5.js');
  return createLocalE5(directory, signal);
};

export type KnowledgeRetrievalErrorCode =
  | 'INVALID_QUESTION'
  | 'INVALID_OPTIONS'
  | 'INVALID_MODEL_DIRECTORY'
  | 'NOT_CONFIGURED'
  | 'BUSY'
  | 'CLOSED'
  | 'MODEL_FAILED'
  | 'EMBEDDING_FAILED'
  | 'TOKEN_LIMIT_EXCEEDED'
  | 'DATABASE_FAILED'
  | 'TIMEOUT'
  | 'ABORTED';

/** Fixed diagnostics only. No native causes, inputs, vectors or SQL retained. */
export class KnowledgeRetrievalError extends Error {
  constructor(readonly code: KnowledgeRetrievalErrorCode) {
    super(`Knowledge retrieval failed: ${code}.`);
    this.name = 'KnowledgeRetrievalError';
  }
}

/** One model and operation per singleton; no model I/O during Nest bootstrap. */
@Injectable()
export class KnowledgeRetrievalService implements OnModuleDestroy {
  private directory?: string;
  private model?: RetrievalQueryModel;
  private active?: Promise<SemanticKnowledgeMatch[]>;
  private cancelActive?: () => void;
  private releasing?: Promise<void>;
  private closing?: Promise<void>;
  private closed = false;

  constructor(
    @Inject(KnowledgeSemanticSearchService)
    private readonly semantic: Pick<KnowledgeSemanticSearchService, 'search'>,
    @Optional()
    @Inject(RETRIEVAL_MODEL_LOADER)
    private readonly loadModel: RetrievalModelLoader = loadLocalModel,
  ) {}

  /** Bind an existing local directory once; no reads, loading or downloads. */
  configureModel(directory: unknown): void {
    if (this.closed) throw new KnowledgeRetrievalError('CLOSED');
    const parsed = directorySchema.safeParse(directory);
    if (!parsed.success)
      throw new KnowledgeRetrievalError('INVALID_MODEL_DIRECTORY');
    const absolute = resolve(parsed.data);
    if (this.directory && this.directory !== absolute)
      throw new KnowledgeRetrievalError('INVALID_MODEL_DIRECTORY');
    this.directory = absolute;
  }

  async search(
    question: unknown,
    options: unknown = {},
  ): Promise<SemanticKnowledgeMatch[]> {
    const input = questionSchema.safeParse(question);
    if (!input.success) throw new KnowledgeRetrievalError('INVALID_QUESTION');
    const parsed = optionsSchema.safeParse(options);
    if (!parsed.success) throw new KnowledgeRetrievalError('INVALID_OPTIONS');
    const { signal, timeoutMs, limit, sourceType } = parsed.data;
    if (signal?.aborted) throw new KnowledgeRetrievalError('ABORTED');
    if (this.closed) throw new KnowledgeRetrievalError('CLOSED');
    if (!this.directory) throw new KnowledgeRetrievalError('NOT_CONFIGURED');
    if (this.active) throw new KnowledgeRetrievalError('BUSY');

    const directory = this.directory;
    const controller = new AbortController();
    const expires = performance.now() + timeoutMs;
    let stopped: KnowledgeRetrievalError | undefined;
    let rejectStop!: (error: KnowledgeRetrievalError) => void;
    const interruption = new Promise<never>((_, reject) => {
      rejectStop = reject;
    });
    const stop = (code: 'TIMEOUT' | 'ABORTED' | 'CLOSED') => {
      if (stopped) return;
      stopped = new KnowledgeRetrievalError(code);
      rejectStop(stopped);
      controller.abort();
    };
    const check = () => {
      if (!stopped && performance.now() >= expires) stop('TIMEOUT');
      if (stopped) throw stopped;
    };
    const onAbort = () => stop('ABORTED');
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => stop('TIMEOUT'), timeoutMs);
    this.cancelActive = () => stop('CLOSED');

    const run = async (): Promise<SemanticKnowledgeMatch[]> => {
      try {
        check();
        if (!this.model) {
          try {
            this.model = await this.loadModel(directory, controller.signal);
          } catch {
            check();
            throw new KnowledgeRetrievalError('MODEL_FAILED');
          }
        }
        check();
        let embedding;
        try {
          embedding = await this.model.client.embedQuery(input.data, {
            signal: controller.signal,
            timeoutMs: Math.max(1, Math.ceil(expires - performance.now())),
          });
        } catch (error) {
          check();
          if (error instanceof EmbeddingError) {
            if (error.code === 'TIMEOUT' || error.code === 'ABORTED') {
              stop(error.code);
              check();
            }
            if (error.code === 'TOKEN_LIMIT_EXCEEDED')
              throw new KnowledgeRetrievalError('TOKEN_LIMIT_EXCEEDED');
          }
          throw new KnowledgeRetrievalError('EMBEDDING_FAILED');
        }
        check();
        let matches: SemanticKnowledgeMatch[];
        try {
          // Forward the complete embedQuery object, without copying its profile.
          matches = await this.semantic.search(embedding, {
            limit,
            sourceType,
          });
        } catch (error) {
          check();
          if (
            error instanceof SemanticSearchError &&
            error.code !== 'DATABASE_FAILED'
          )
            throw new KnowledgeRetrievalError('EMBEDDING_FAILED');
          throw new KnowledgeRetrievalError('DATABASE_FAILED');
        }
        check();
        return matches;
      } finally {
        // embedQuery may settle before native inference. close() drains it.
        if (controller.signal.aborted) await this.releaseModel();
      }
    };

    // Defer work until the admission lock is installed, including loader calls.
    const operation = Promise.resolve()
      .then(run)
      .finally(() => {
        this.active = undefined;
        this.cancelActive = undefined;
      });
    this.active = operation;
    try {
      return await Promise.race([interruption, operation]);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  /** Terminal and idempotent. Wait for loading/native/SQL work before release. */
  close(): Promise<void> {
    if (!this.closing) {
      this.closed = true;
      this.cancelActive?.();
      this.closing = (async () => {
        await this.active?.catch(() => {});
        await this.releaseModel();
      })();
    }
    return this.closing;
  }

  onModuleDestroy(): Promise<void> {
    return this.close();
  }

  private releaseModel(): Promise<void> {
    if (this.releasing) return this.releasing;
    if (!this.model) return Promise.resolve();
    const model = this.model;
    this.releasing = Promise.resolve()
      .then(() => model.close())
      .then(() => {
        this.model = undefined;
        this.releasing = undefined;
      })
      .catch(() => {
        // Uncertain native release is terminal: never allocate another session.
        this.closed = true;
        throw new KnowledgeRetrievalError('MODEL_FAILED');
      });
    return this.releasing;
  }
}
