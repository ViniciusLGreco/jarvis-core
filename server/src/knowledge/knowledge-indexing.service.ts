import {
  Inject,
  Injectable,
  Logger,
  Optional,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import type { EmbeddingResult } from './embedding-client.js';
import {
  KnowledgeEmbeddingsService,
  KnowledgeEmbeddingError,
  type KnowledgeEmbeddingErrorCode,
} from './knowledge-embeddings.service.js';
import {
  KnowledgeRetrievalService,
  KnowledgeRetrievalError,
  type KnowledgeRetrievalErrorCode,
} from './knowledge-retrieval.service.js';
import type { KnowledgeTextChunk } from './text-chunker.js';

export const INDEXING_LIMITS = Object.freeze({
  pending: 32,
  statuses: 64,
  maxContentBytes: 65_536,
  maxChunks: 384,
  maxChunkSize: 256,
  overlap: 32,
  timeoutMs: 60_000,
});
const persistedSource = z.object({ id: z.uuid(), deletedAt: z.null() });
type Code =
  | KnowledgeEmbeddingErrorCode
  | KnowledgeRetrievalErrorCode
  | 'INDEXING_FAILED'
  | 'QUEUE_FULL';
export interface IndexingStatus {
  readonly state:
    | 'queued'
    | 'running'
    | 'published'
    | 'unchanged'
    | 'failed'
    | 'cancelled'
    | 'disabled';
  readonly code?: Code;
  readonly invalidationFailed?: boolean;
}
type Batch = { chunk: KnowledgeTextChunk; embedding: EmbeddingResult }[];

/** Volatile, bounded, one-worker queue. Only IDs wait; HTTP never awaits ONNX. */
@Injectable()
export class KnowledgeIndexingService implements OnModuleDestroy {
  private readonly logger = new Logger(KnowledgeIndexingService.name);
  private enabled = false;
  private closed = false;
  private readonly pending = new Set<string>();
  private readonly statuses = new Map<string, IndexingStatus>();
  private worker?: Promise<void>;
  private active?: { id: string; controller: AbortController };
  private closing?: Promise<void>;
  // One bounded, fully validated batch: metadata-only revisions can reuse inference.
  private cached?: { id: string; hash: string; batch: Batch };

  constructor(
    @Inject(KnowledgeEmbeddingsService)
    private readonly embeddings: Pick<
      KnowledgeEmbeddingsService,
      'prepare' | 'publish' | 'findPublished' | 'invalidate'
    >,
    @Inject(KnowledgeRetrievalService)
    private readonly models: Pick<
      KnowledgeRetrievalService,
      'configureModel' | 'withDocuments' | 'whenIdle' | 'close'
    >,
    @Optional() @Inject(ConfigService) config?: ConfigService,
  ) {
    const directory = config?.get<string>('KNOWLEDGE_E5_MODEL_DIRECTORY');
    if (directory !== undefined) this.configureModel(directory);
  }

  /** Explicit opt-in after migrations have been installed on the intended database. */
  configureModel(directory: unknown): void {
    if (this.closed) throw new KnowledgeRetrievalError('CLOSED');
    this.models.configureModel(directory);
    this.enabled = true;
  }

  enqueue(source: unknown): IndexingStatus {
    const parsed = persistedSource.safeParse(source);
    if (!parsed.success) return { state: 'failed', code: 'SOURCE_UNAVAILABLE' };
    const { id } = parsed.data;
    if (this.closed)
      return this.record(id, { state: 'failed', code: 'CLOSED' });
    if (!this.enabled)
      return this.record(id, { state: 'disabled', code: 'NOT_CONFIGURED' });
    if (!this.pending.has(id) && this.pending.size >= INDEXING_LIMITS.pending) {
      this.logger.warn('Knowledge indexing failed: QUEUE_FULL.');
      return this.record(id, { state: 'failed', code: 'QUEUE_FULL' });
    }
    this.pending.add(id);
    const status = this.record(id, { state: 'queued' });
    this.kick();
    return status;
  }

  status(id: string): IndexingStatus | undefined {
    return this.statuses.get(id);
  }

  availability() {
    return {
      configured: this.enabled,
      closed: this.closed,
      capacity: this.closed ? 0 : INDEXING_LIMITS.pending - this.pending.size,
    };
  }

  hasWork(id: string): boolean {
    return this.active?.id === id || this.pending.has(id);
  }

  cancel(id: string): void {
    this.pending.delete(id);
    if (this.cached?.id === id) this.cached = undefined;
    if (this.active?.id === id) this.active.controller.abort();
    if (this.statuses.has(id))
      this.record(id, { state: 'cancelled', code: 'ABORTED' });
  }

  async whenIdle(): Promise<void> {
    while (this.worker) await this.worker;
  }

  close(): Promise<void> {
    if (!this.closing) {
      this.closed = true;
      for (const id of this.pending)
        this.record(id, { state: 'cancelled', code: 'CLOSED' });
      this.pending.clear();
      this.active?.controller.abort();
      this.cached = undefined;
      this.closing = (async () => {
        await this.whenIdle();
        await this.models.close();
      })();
    }
    return this.closing;
  }

  onModuleDestroy(): Promise<void> {
    return this.close();
  }

  private kick(): void {
    if (this.worker || this.closed) return;
    this.worker = new Promise<void>((resolve) => setImmediate(resolve))
      .then(async () => {
        while (!this.closed && this.pending.size) {
          const id = this.pending.values().next().value!;
          this.pending.delete(id);
          await this.process(id);
        }
      })
      .finally(() => {
        this.worker = undefined;
        if (!this.closed && this.pending.size) this.kick();
      });
  }

  private async process(id: string): Promise<void> {
    const controller = new AbortController();
    this.active = { id, controller };
    this.record(id, { state: 'running' });
    let generationId: string | undefined;
    try {
      const state = await this.models.withDocuments(
        async (context) => {
          let current: Awaited<
            ReturnType<KnowledgeEmbeddingsService['findPublished']>
          >;
          try {
            current = await this.embeddings.findPublished(id);
          } catch (error) {
            // An old runtime/profile is pending too; do not let its read block replacement.
            if (
              error instanceof KnowledgeEmbeddingError &&
              (error.code === 'STALE_GENERATION' ||
                error.code === 'INCOMPATIBLE_MODEL')
            )
              current = [];
            else throw error;
          }
          context.check();
          if (
            current.length &&
            current.every(
              (row) =>
                row.maxChunkSize === INDEXING_LIMITS.maxChunkSize &&
                row.overlap === INDEXING_LIMITS.overlap,
            )
          ) {
            return 'unchanged' as const;
          }
          const prepared = await this.embeddings.prepare(
            id,
            {
              maxChunkSize: INDEXING_LIMITS.maxChunkSize,
              overlap: INDEXING_LIMITS.overlap,
              maxContentBytes: INDEXING_LIMITS.maxContentBytes,
              maxChunks: INDEXING_LIMITS.maxChunks,
            },
            context.signal,
          );
          generationId = prepared.generationId;
          context.check();
          const cached =
            this.cached?.id === id && this.cached.hash === prepared.sourceHash
              ? this.cached.batch
              : undefined;
          const batch: Batch = [];
          for (const chunk of prepared.chunks) {
            context.check();
            const previous = cached?.[chunk.index];
            const embedding =
              previous &&
              previous.chunk.text === chunk.text &&
              previous.chunk.startOffset === chunk.startOffset &&
              previous.chunk.endOffset === chunk.endOffset
                ? previous.embedding
                : await context.embedDocument(chunk.text);
            context.check();
            batch.push({ chunk, embedding });
          }
          context.check();
          await this.embeddings.publish(generationId, batch, context.signal);
          context.check();
          this.cached = { id, hash: prepared.sourceHash, batch };
          return 'published' as const;
        },
        { signal: controller.signal, timeoutMs: INDEXING_LIMITS.timeoutMs },
      );
      this.record(id, { state });
    } catch (error) {
      // A timeout may precede native/SQL completion. Drain before cleanup/admission.
      await this.models.whenIdle();
      let invalidationFailed = false;
      if (generationId) {
        try {
          await this.embeddings.invalidate(generationId);
        } catch {
          invalidationFailed = true;
        }
      }
      const code: Code =
        error instanceof KnowledgeEmbeddingError ||
        error instanceof KnowledgeRetrievalError
          ? error.code
          : 'INDEXING_FAILED';
      this.logger.warn(`Knowledge indexing failed: ${code}.`);
      this.record(id, {
        state: code === 'ABORTED' || code === 'CLOSED' ? 'cancelled' : 'failed',
        code,
        invalidationFailed,
      });
    } finally {
      this.active = undefined;
    }
  }

  private record(id: string, status: IndexingStatus): IndexingStatus {
    this.statuses.delete(id);
    this.statuses.set(id, Object.freeze(status));
    if (this.statuses.size > INDEXING_LIMITS.statuses)
      this.statuses.delete(this.statuses.keys().next().value!);
    return status;
  }
}
