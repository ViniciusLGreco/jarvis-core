import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import {
  KnowledgeEmbeddingsService,
  KnowledgeEmbeddingError,
} from './knowledge-embeddings.service.js';
import {
  KnowledgeIndexingService,
  INDEXING_LIMITS,
  type IndexingStatus,
} from './knowledge-indexing.service.js';

export const RECONCILIATION_LIMITS = Object.freeze({
  pageSize: 8,
  intervalMs: 300_000,
  pollMs: 250,
  queryTimeoutMs: 10_000,
});
type StopCode = 'ABORTED' | 'CLOSED' | 'NOT_CONFIGURED' | 'DATABASE_TIMEOUT';
class ReconciliationStop extends Error {
  constructor(readonly code: StopCode) {
    super(code);
  }
}
export interface ReconciliationState {
  phase:
    | 'idle'
    | 'scanning'
    | 'waiting_for_capacity'
    | 'waiting_for_indexing'
    | 'not_configured'
    | 'retry_wait'
    | 'closed';
  cursor?: string;
  visited: number;
  enqueued: number;
  completed: number;
  failed: number;
  unavailable: number;
  deferred: number;
  lastCode?: IndexingStatus['code'] | 'DATABASE_TIMEOUT';
}

/** A cursor is a scan hint, never a durable acknowledgement of publication. */
@Injectable()
export class KnowledgeReconciliationService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  // Shared across Nest contexts using this module in the same backend process.
  private static owner?: KnowledgeReconciliationService;
  private readonly logger = new Logger(KnowledgeReconciliationService.name);
  private readonly controller = new AbortController();
  private timer?: ReturnType<typeof setTimeout>;
  private running?: Promise<void>;
  private reading?: Promise<{ id: string }[]>;
  private closing?: Promise<void>;
  private closed = false;
  private ownedId?: string;
  private snapshot: ReconciliationState = {
    phase: 'idle',
    visited: 0,
    enqueued: 0,
    completed: 0,
    failed: 0,
    unavailable: 0,
    deferred: 0,
  };

  constructor(
    @Inject(KnowledgeEmbeddingsService)
    private readonly embeddings: Pick<
      KnowledgeEmbeddingsService,
      'findPending'
    >,
    @Inject(KnowledgeIndexingService)
    private readonly indexing: Pick<
      KnowledgeIndexingService,
      'availability' | 'hasWork' | 'enqueue' | 'status' | 'cancel'
    >,
  ) {}

  onApplicationBootstrap(): void {
    this.schedule(0);
  }

  state(): Readonly<ReconciliationState> {
    return { ...this.snapshot };
  }

  /** One scan per singleton, shared by automatic/manual callers. No native worker here. */
  reconcile(): Promise<void> {
    if (this.closed) return this.closing ?? Promise.resolve();
    if (this.running) return this.running;
    clearTimeout(this.timer);
    this.timer = undefined;
    if (
      KnowledgeReconciliationService.owner &&
      KnowledgeReconciliationService.owner !== this
    ) {
      this.snapshot.phase = 'retry_wait';
      this.snapshot.lastCode = 'BUSY';
      this.schedule(RECONCILIATION_LIMITS.intervalMs);
      return Promise.resolve();
    }
    KnowledgeReconciliationService.owner = this;
    this.running = Promise.resolve()
      .then(() => this.scan())
      .finally(() => {
        this.running = undefined;
        this.releaseOwnership();
        if (!this.closed && this.snapshot.phase !== 'closed')
          this.schedule(RECONCILIATION_LIMITS.intervalMs);
      });
    return this.running;
  }

  close(): Promise<void> {
    if (!this.closing) {
      this.closed = true;
      clearTimeout(this.timer);
      this.timer = undefined;
      this.controller.abort();
      if (this.ownedId) this.indexing.cancel(this.ownedId);
      this.closing = (async () => {
        await this.running;
        this.snapshot.phase = 'closed';
      })();
    }
    return this.closing;
  }

  onModuleDestroy(): Promise<void> {
    return this.close();
  }

  private schedule(ms: number): void {
    if (this.closed || this.timer || this.running) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.reconcile();
    }, ms);
    this.timer.unref();
  }

  private check(): void {
    if (this.closed) throw new ReconciliationStop('ABORTED');
    const availability = this.indexing.availability();
    if (availability.closed) throw new ReconciliationStop('CLOSED');
    if (!availability.configured)
      throw new ReconciliationStop('NOT_CONFIGURED');
  }

  private async scan(): Promise<void> {
    try {
      this.check();
      if (this.reading) throw new ReconciliationStop('DATABASE_TIMEOUT');
      if (!this.snapshot.cursor)
        this.snapshot = {
          phase: 'scanning',
          visited: 0,
          enqueued: 0,
          completed: 0,
          failed: 0,
          unavailable: 0,
          deferred: 0,
        };
      while (true) {
        this.check();
        this.snapshot.phase = 'scanning';
        const reading = this.embeddings.findPending({
          after: this.snapshot.cursor,
          limit: RECONCILIATION_LIMITS.pageSize,
          maxChunkSize: INDEXING_LIMITS.maxChunkSize,
          overlap: INDEXING_LIMITS.overlap,
        });
        this.reading = reading;
        const clearReading = () => {
          if (this.reading === reading) this.reading = undefined;
          this.releaseOwnership();
        };
        void reading.then(clearReading, clearReading);
        const rows = await this.wait(
          reading,
          RECONCILIATION_LIMITS.queryTimeoutMs,
        );
        this.check();
        if (!rows.length) {
          this.snapshot.cursor = undefined;
          this.snapshot.phase = 'idle';
          return;
        }
        for (const { id } of rows) {
          await this.submit(id);
          this.check();
          this.snapshot.cursor = id;
          this.snapshot.visited++;
        }
      }
    } catch (error) {
      if (error instanceof ReconciliationStop) {
        this.snapshot.lastCode = error.code;
        this.snapshot.phase =
          error.code === 'NOT_CONFIGURED'
            ? 'not_configured'
            : error.code === 'ABORTED' || error.code === 'CLOSED'
              ? 'closed'
              : 'retry_wait';
        if (error.code === 'DATABASE_TIMEOUT')
          this.logger.warn('Knowledge reconciliation: DATABASE_TIMEOUT.');
      } else {
        this.snapshot.phase = 'retry_wait';
        this.snapshot.lastCode =
          error instanceof KnowledgeEmbeddingError
            ? error.code
            : 'PERSISTENCE_FAILED';
        this.logger.warn(
          `Knowledge reconciliation: ${this.snapshot.lastCode}.`,
        );
      }
    } finally {
      this.ownedId = undefined;
    }
  }

  private async submit(id: string): Promise<void> {
    while (true) {
      this.check();
      if (this.indexing.hasWork(id)) break;
      if (this.indexing.availability().capacity === 0) {
        this.snapshot.phase = 'waiting_for_capacity';
        await this.pause();
        continue;
      }
      const status = this.indexing.enqueue({ id, deletedAt: null });
      if (status.code === 'QUEUE_FULL') {
        this.snapshot.phase = 'waiting_for_capacity';
        await this.pause();
        continue;
      }
      if (status.code === 'NOT_CONFIGURED' || status.code === 'CLOSED')
        throw new ReconciliationStop(status.code);
      if (status.state !== 'queued') {
        this.recordResult(status);
        return;
      }
      this.ownedId = id;
      this.snapshot.enqueued++;
      break;
    }
    this.snapshot.phase = 'waiting_for_indexing';
    while (this.indexing.hasWork(id)) {
      this.check();
      await this.pause();
    }
    this.ownedId = undefined;
    this.recordResult(this.indexing.status(id));
  }

  private releaseOwnership(): void {
    // An expired/cancelled read still occupies the process lease until it settles.
    if (
      !this.running &&
      !this.reading &&
      KnowledgeReconciliationService.owner === this
    )
      KnowledgeReconciliationService.owner = undefined;
  }

  private recordResult(status?: IndexingStatus): void {
    if (status?.code === 'NOT_CONFIGURED' || status?.code === 'CLOSED')
      throw new ReconciliationStop(status.code);
    if (status?.state === 'published' || status?.state === 'unchanged')
      this.snapshot.completed++;
    else if (status?.code === 'SOURCE_UNAVAILABLE') {
      this.snapshot.unavailable++;
      this.snapshot.lastCode = 'SOURCE_UNAVAILABLE';
    } else if (!status || status.state === 'cancelled')
      this.snapshot.deferred++;
    else {
      this.snapshot.failed++;
      this.snapshot.lastCode = status.code ?? 'INDEXING_FAILED';
      this.logger.warn(
        `Knowledge reconciliation job: ${this.snapshot.lastCode}.`,
      );
    }
  }

  private pause(): Promise<void> {
    return new Promise((resolve, reject) => {
      const signal = this.controller.signal;
      if (signal.aborted) {
        reject(new ReconciliationStop('ABORTED'));
        return;
      }
      const abort = () => {
        clearTimeout(timer);
        reject(new ReconciliationStop('ABORTED'));
      };
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', abort);
        resolve();
      }, RECONCILIATION_LIMITS.pollMs);
      signal.addEventListener('abort', abort, { once: true });
    });
  }

  /** Stop waiting without pretending that an already-submitted SQL statement was cancelled. */
  private wait<T>(promise: Promise<T>, timeoutMs?: number): Promise<T> {
    return new Promise((resolve, reject) => {
      const signal = this.controller.signal;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const cleanup = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
      };
      const abort = () => {
        cleanup();
        reject(new ReconciliationStop('ABORTED'));
      };
      if (signal.aborted) {
        abort();
        return;
      }
      signal.addEventListener('abort', abort, { once: true });
      if (timeoutMs !== undefined)
        timer = setTimeout(() => {
          cleanup();
          reject(new ReconciliationStop('DATABASE_TIMEOUT'));
        }, timeoutMs);
      void promise.then(
        (value) => {
          cleanup();
          resolve(value);
        },
        (error) => {
          cleanup();
          reject(error);
        },
      );
    });
  }
}
