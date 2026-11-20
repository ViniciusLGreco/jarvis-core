import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';

export interface FixtureResponse {
  status: number;
  body: unknown;
}
export interface FixtureIO<R extends FixtureResponse> {
  post(payload: Record<string, unknown>): Promise<R>;
  get(id: string): Promise<R>;
  list(page: number, limit: number): Promise<R>;
  softDelete(id: string): Promise<{ affected?: number | null }>;
}
export interface FixtureDiagnostic {
  readonly code: string;
  readonly id?: string;
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw new Error('E2E_FIXTURE_RESPONSE_INVALID');
  return value as Record<string, unknown>;
}

/** Tracks only IDs returned by this instance's successful POSTs. */
export class KnowledgeFixtures<R extends FixtureResponse> {
  readonly namespace: string;
  private readonly ids = new Set<string>();
  private readonly failures: FixtureDiagnostic[] = [];
  private readonly creating = new Set<Promise<R>>();
  private cleaning?: Promise<void>;
  private invalid = false;
  constructor(
    runId: string,
    private readonly io: FixtureIO<R>,
  ) {
    if (!/^[a-f0-9]{32}$/.test(runId))
      throw new Error('E2E_FIXTURE_CONTEXT_INVALID');
    this.namespace = `${runId}-${randomUUID()}`;
  }
  get pendingIds(): readonly string[] {
    return Object.freeze([...this.ids]);
  }
  get diagnostics(): readonly FixtureDiagnostic[] {
    return Object.freeze(
      this.failures.map((item) => Object.freeze({ ...item })),
    );
  }
  private failure(code: string): Error {
    const error = new Error(code);
    // Only synthetic row IDs and fixed codes enter the test report. Getters
    // also retain IDs learned from a creation completing after timeout.
    Object.defineProperties(error, {
      pendingFixtureIds: { enumerable: true, get: () => this.pendingIds },
      fixtureDiagnostics: { enumerable: true, get: () => this.diagnostics },
    });
    return error;
  }
  post(payload: Record<string, unknown>): Promise<R> {
    if (this.cleaning || this.invalid)
      return Promise.reject(new Error('E2E_FIXTURE_CLEANUP_PENDING'));
    const pending = this.postAndRegister(payload);
    this.creating.add(pending);
    void pending.then(
      () => this.creating.delete(pending),
      () => this.creating.delete(pending),
    );
    return pending;
  }
  private async postAndRegister(payload: Record<string, unknown>): Promise<R> {
    let response: R;
    try {
      response = await this.io.post({
        ...payload,
        metadata: {
          ...(payload.metadata === undefined ? {} : object(payload.metadata)),
          fixtureRun: this.namespace,
        },
      });
    } catch {
      this.invalid = true;
      this.failures.push({ code: 'E2E_FIXTURE_CREATE_UNCERTAIN' });
      throw this.failure('E2E_FIXTURE_CREATE_FAILED');
    }
    if (response.status === 201) {
      try {
        const id = object(response.body).id;
        if (typeof id !== 'string' || !uuid.test(id)) throw new Error();
        this.ids.add(id); // Before any functional assertions can fail.
      } catch {
        this.invalid = true;
        this.failures.push({ code: 'E2E_FIXTURE_ID_UNKNOWN' });
        throw this.failure('E2E_FIXTURE_ID_UNKNOWN');
      }
    }
    return response;
  }
  async create(payload: Record<string, unknown>): Promise<R> {
    const response = await this.post(payload);
    if (response.status !== 201) throw new Error('E2E_FIXTURE_CREATE_FAILED');
    return response;
  }
  async missingId(): Promise<string> {
    const id = randomUUID();
    // Never PATCH/DELETE a fixed ID that might belong to a preexisting row.
    if ((await this.io.get(id)).status !== 404)
      throw new Error('E2E_FIXTURE_ID_COLLISION');
    return id;
  }
  async listed(
    id: string,
  ): Promise<{ response: R; item: Record<string, unknown> }> {
    if (!this.ids.has(id)) throw new Error('E2E_FIXTURE_NOT_OWNED');
    let pages = 1;
    for (let page = 1; page <= pages; page++) {
      const response = await this.io.list(page, 100);
      if (response.status !== 200) throw new Error('E2E_FIXTURE_LIST_FAILED');
      const body = object(response.body),
        pagination = object(body.pagination);
      if (
        !Array.isArray(body.items) ||
        pagination.page !== page ||
        pagination.limit !== 100 ||
        !Number.isSafeInteger(pagination.totalPages) ||
        Number(pagination.totalPages) < 0 ||
        Number(pagination.totalPages) > 1000000
      ) {
        throw new Error('E2E_FIXTURE_RESPONSE_INVALID');
      }
      if (page === 1) pages = Number(pagination.totalPages);
      const found = body.items.map(object).find((item) => item.id === id);
      if (found) return { response, item: found };
    }
    throw new Error('E2E_FIXTURE_NOT_LISTED');
  }
  cleanup(): Promise<void> {
    this.cleaning ??= this.clean().finally(() => {
      this.cleaning = undefined;
    });
    return this.cleaning;
  }
  private async clean(): Promise<void> {
    let failed = false;
    const deadline = performance.now() + 5000;
    let exhausted = false;
    const bounded = async <T>(action: () => Promise<T>) => {
      const remaining = deadline - performance.now();
      if (exhausted || remaining <= 0) {
        exhausted = true;
        throw new Error('E2E_FIXTURE_CLEANUP_TIMEOUT');
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const result = await Promise.race([
          Promise.resolve().then(action),
          new Promise<never>((_ok, fail) => {
            timer = setTimeout(() => {
              exhausted = true;
              fail(new Error('E2E_FIXTURE_CLEANUP_TIMEOUT'));
            }, remaining);
          }),
        ]);
        if (performance.now() >= deadline) {
          exhausted = true;
          throw new Error('E2E_FIXTURE_CLEANUP_TIMEOUT');
        }
        return result;
      } finally {
        clearTimeout(timer);
      }
    };
    try {
      await bounded(() => Promise.allSettled(this.creating));
    } catch {
      this.invalid = true;
      this.failures.push({ code: 'E2E_FIXTURE_CLEANUP_TIMEOUT' });
      throw this.failure('E2E_FIXTURE_CLEANUP_FAILED');
    }
    for (const id of this.ids) {
      try {
        const result = await bounded(() => this.io.softDelete(id));
        if (
          !Number.isSafeInteger(result.affected) ||
          Number(result.affected) < 0 ||
          Number(result.affected) > 1
        )
          throw new Error();
        this.ids.delete(id); // Zero also covers an already absent/deleted fixture.
      } catch {
        failed = true;
        this.invalid = true;
        this.failures.push({ code: 'E2E_FIXTURE_CLEANUP_FAILED', id });
        // Do not dispatch more writes once the local cleanup budget is gone.
        if (exhausted) break;
      }
    }
    if (failed) throw this.failure('E2E_FIXTURE_CLEANUP_FAILED');
  }
  assertClean(): void {
    if (this.ids.size || this.failures.length)
      throw this.failure('E2E_FIXTURE_CLEANUP_FAILED');
  }
}
