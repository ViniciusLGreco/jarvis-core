import { closeSync, openSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { performance } from 'node:perf_hooks';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type {
  BrokerModule,
  PoolTimingStage,
} from '../../scripts/postgres/isolation.mjs';
import { z } from 'zod';
import { requirePrivateWorkerContext } from '../../src/config/application-config.js';
import { checkPathTree } from '../../scripts/postgres/isolation.mjs';

const stages = [
  'setup',
  'create',
  'request',
  'assertion',
  'cleanup',
  'pool',
  'session-check',
  'attestation',
  'query',
  'transaction-begin',
  'commit',
  'rollback',
  'transaction',
  'http-response',
  'client-timeout',
] as const;
const operations = [
  'test',
  'create',
  'post',
  'get',
  'patch',
  'delete',
  'list',
  'listed',
  'missingId',
  'cleanup',
  'assertClean',
  'assertion',
  'pool',
  'session-check',
  'attestation',
  'query',
  'transaction-begin',
  'commit',
  'rollback',
  'transaction',
  'http-response',
  'client-timeout',
] as const;
const categories = [
  'none',
  'http-status',
  'assertion',
  'timeout',
  'connection',
  'fixture-create',
  'fixture-cleanup',
  'fixture-lookup',
  'fixture-response',
  'database-permission',
  'database-constraint',
  'database',
  'process',
  'unknown',
] as const;
const sqlstates = [
  '42501',
  '28P01',
  '23502',
  '23503',
  '23505',
  '23514',
  '22P02',
  '42P01',
  '42703',
  '57014',
  '40001',
  '40P01',
  '08003',
  '08006',
  '53300',
  '57P01',
] as const;
type Stage = (typeof stages)[number];
type Operation = (typeof operations)[number];
type Category = (typeof categories)[number];
interface Registry {
  readonly diagnostics: readonly unknown[];
  readonly pendingIds: readonly string[];
}
const status = z.number().int().min(100).max(599).nullable();
export const functionalEvidenceSchema = z.strictObject({
  sequence: z.number().int().min(1).max(256),
  ordinal: z.number().int().min(1).max(13),
  stage: z.enum(stages),
  operation: z.enum(operations),
  outcome: z.enum(['started', 'completed', 'failed', 'pending']),
  httpStatus: status,
  expectedStatus: status,
  category: z.enum(categories),
  sqlstate: z.enum(sqlstates).nullable(),
  fixtureInvalidated: z.boolean(),
  fixtureRegistered: z.boolean(),
  file: z.literal('knowledge').default('knowledge'),
  durationMs: z.number().int().min(0).max(1_800_000).nullable().default(null),
  requestId: z.number().int().min(1).max(64).nullable().default(null),
  clientExpired: z.boolean().default(false),
  pending: z.boolean().default(false),
  pendingStages: z.array(z.enum(stages)).max(7).default([]),
  transactionActive: z.boolean().default(false),
});
export type FunctionalEvidence = z.infer<typeof functionalEvidenceSchema>;
type Measurement = Pick<
  FunctionalEvidence,
  | 'durationMs'
  | 'requestId'
  | 'clientExpired'
  | 'pending'
  | 'pendingStages'
  | 'transactionActive'
>;
interface RequestTiming {
  ordinal: number;
  id: number | null;
  operation: Operation;
  started: number;
  expired: boolean;
  transactionAt: number | null;
  active: Map<object, { stage: PoolTimingStage; started: number }>;
}
interface TimingOptions {
  now?: () => number;
  observePool?: BrokerModule['observeAttestedPool'];
}
const own = (value: unknown, key: string): unknown =>
  value !== null && typeof value === 'object'
    ? Object.getOwnPropertyDescriptor(value, key)?.value
    : undefined;
const safeStatus = (value: unknown): number | null =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= 100 &&
  value <= 599
    ? value
    : null;
function failure(error: unknown): {
  category: Category;
  sqlstate: FunctionalEvidence['sqlstate'];
} {
  const code = own(error, 'code') ?? own(own(error, 'driverError'), 'code');
  const sqlstate = sqlstates.find((item) => item === code) ?? null;
  if (sqlstate)
    return {
      category:
        sqlstate === '42501'
          ? 'database-permission'
          : sqlstate.startsWith('23')
            ? 'database-constraint'
            : 'database',
      sqlstate,
    };
  if (
    (code === 'ECONNABORTED' && typeof own(error, 'timeout') === 'number') ||
    code === 'TIMEOUT' ||
    code === 'ETIMEDOUT'
  )
    return { category: 'timeout', sqlstate: null };
  if (code === 'ECONNREFUSED' || code === 'ECONNRESET' || code === 'EPIPE')
    return { category: 'connection', sqlstate: null };
  if (code === 'PROCESS_FAILED') return { category: 'process', sqlstate: null };
  const marker = own(error, 'message');
  const markers: Record<string, Category> = {
    E2E_FIXTURE_CREATE_FAILED: 'fixture-create',
    E2E_FIXTURE_ID_UNKNOWN: 'fixture-create',
    E2E_FIXTURE_CLEANUP_FAILED: 'fixture-cleanup',
    E2E_FIXTURE_CLEANUP_PENDING: 'fixture-cleanup',
    E2E_FIXTURE_CLEANUP_TIMEOUT: 'fixture-cleanup',
    E2E_FIXTURE_ID_COLLISION: 'fixture-lookup',
    E2E_FIXTURE_LIST_FAILED: 'fixture-lookup',
    E2E_FIXTURE_NOT_LISTED: 'fixture-lookup',
    E2E_FIXTURE_NOT_OWNED: 'fixture-lookup',
    E2E_FIXTURE_RESPONSE_INVALID: 'fixture-response',
  };
  return {
    category:
      typeof marker === 'string' && Object.hasOwn(markers, marker)
        ? markers[marker]!
        : own(error, 'name') === 'AssertionError' || code === 'ERR_ASSERTION'
          ? 'assertion'
          : 'unknown',
    sqlstate: null,
  };
}

/** Narrow test-only evidence. No titles, IDs, URLs, payloads, errors or SQL enter the sink. */
export class KnowledgeEvidence {
  private sequence = 0;
  private registry?: Registry;
  private stage: Stage = 'setup';
  private fault = false;
  private closed = false;
  private readonly storage = new AsyncLocalStorage<RequestTiming>();
  private readonly requests: RequestTiming[] = [];
  private readonly detach: (() => void)[] = [];
  private readonly now: () => number;
  private nextRequest = 0;
  ordinal = 0;
  constructor(
    private readonly sink: (line: string) => void,
    private readonly dispose: () => void = () => {},
    private readonly timing: TimingOptions = {},
  ) {
    this.now = timing.now ?? (() => performance.now());
  }
  private detailed(ordinal: number) {
    return [1, 3, 9, 11].includes(ordinal);
  }
  private elapsed(started: number) {
    return Math.max(0, Math.round(this.now() - started));
  }
  private measurement(
    context: RequestTiming,
    started: number,
    pending = false,
  ): Measurement {
    return {
      durationMs: this.elapsed(started),
      requestId: context.id,
      clientExpired: context.expired,
      pending,
      pendingStages: [
        ...new Set([...context.active.values()].map((span) => span.stage)),
      ],
      transactionActive: context.transactionAt !== null,
    };
  }
  private span = (stage: PoolTimingStage) => {
    const context = this.storage.getStore();
    if (!context || this.closed) return;
    const token = {},
      started = this.now();
    context.active.set(token, { stage, started });
    return (error?: unknown) => {
      context.active.delete(token);
      if (stage === 'transaction-begin' && error === undefined)
        context.transactionAt = started;
      this.record(
        stage,
        stage,
        error === undefined ? 'completed' : 'failed',
        null,
        this.state(),
        error,
        null,
        this.measurement(context, started),
        context.ordinal,
      );
      if (
        (stage === 'commit' || stage === 'rollback') &&
        error === undefined &&
        context.transactionAt !== null
      ) {
        const transactionAt = context.transactionAt;
        context.transactionAt = null;
        this.record(
          'transaction',
          'transaction',
          'completed',
          null,
          this.state(),
          undefined,
          null,
          this.measurement(context, transactionAt),
          context.ordinal,
        );
      }
    };
  };
  /** Install only on the authenticated E2E datasource and its own HTTP server. */
  attach(server: Server, source: unknown) {
    const observe =
      this.timing.observePool ??
      ((pool, observer) =>
        (
          createRequire(import.meta.url)(
            fileURLToPath(
              new URL('../../scripts/e2e/broker.mjs', import.meta.url),
            ),
          ) as BrokerModule
        ).observeAttestedPool(pool, observer));
    this.detach.push(observe(own(own(source, 'driver'), 'master'), this.span));
    const original = Reflect.get(server, 'emit') as typeof server.emit;
    const wrapped: typeof server.emit = (
      event: string | symbol,
      ...args: unknown[]
    ) => {
      if (event !== 'request' || !this.detailed(this.ordinal))
        return Reflect.apply(original, server, [event, ...args]) as boolean;
      if (this.nextRequest >= 64) {
        this.fault = true;
        return Reflect.apply(original, server, [event, ...args]) as boolean;
      }
      const req = args[0] as IncomingMessage,
        res = args[1] as ServerResponse;
      const operation =
        req.method === 'POST'
          ? 'post'
          : req.method === 'GET'
            ? 'get'
            : req.method === 'PATCH'
              ? 'patch'
              : req.method === 'DELETE'
                ? 'delete'
                : 'request';
      const context: RequestTiming = {
        ordinal: this.ordinal,
        id: ++this.nextRequest,
        operation: operation === 'request' ? 'http-response' : operation,
        started: this.now(),
        expired: false,
        transactionAt: null,
        active: new Map(),
      };
      this.requests.push(context);
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        this.record(
          'http-response',
          'http-response',
          'completed',
          null,
          this.state(),
          undefined,
          safeStatus(res.statusCode),
          this.measurement(context, context.started),
          context.ordinal,
        );
      };
      const close = () => {
        if (finished) return;
        finished = true;
        this.record(
          'http-response',
          'http-response',
          'failed',
          null,
          this.state(),
          { code: 'ECONNRESET' },
          res.headersSent ? safeStatus(res.statusCode) : null,
          this.measurement(context, context.started, context.active.size > 0),
          context.ordinal,
        );
      };
      res.once('finish', finish);
      res.once('close', close);
      this.detach.push(() => {
        res.removeListener('finish', finish);
        res.removeListener('close', close);
      });
      return this.storage.run(
        context,
        () => Reflect.apply(original, server, [event, ...args]) as boolean,
      );
    };
    server.emit = wrapped;
    this.detach.push(() => {
      if (server.emit === wrapped) server.emit = original;
    });
  }
  private clientTimeout(
    ordinal: number,
    operation: Operation,
    started: number,
  ) {
    const context = this.requests.findLast(
      (item) => item.ordinal === ordinal && item.operation === operation,
    );
    if (!context) return;
    context.expired = true;
    this.record(
      'client-timeout',
      'client-timeout',
      'failed',
      null,
      this.state(),
      { code: 'TIMEOUT' },
      null,
      this.measurement(context, started, context.active.size > 0),
      ordinal,
    );
    for (const span of context.active.values())
      this.record(
        span.stage,
        span.stage,
        'pending',
        null,
        this.state(),
        { code: 'TIMEOUT' },
        null,
        this.measurement(context, span.started, true),
        ordinal,
      );
  }
  private state() {
    return {
      fixtureInvalidated: Boolean(this.registry?.diagnostics.length),
      fixtureRegistered: Boolean(this.registry?.pendingIds.length),
    };
  }
  private record(
    operation: Operation,
    stage: Stage,
    outcome: FunctionalEvidence['outcome'],
    expectedStatus: number | null,
    before: ReturnType<KnowledgeEvidence['state']>,
    error?: unknown,
    httpStatus: number | null = null,
    measurement: Partial<Measurement> = {},
    ordinal = this.ordinal,
  ) {
    if (this.closed) return;
    try {
      const result =
        outcome === 'failed' || outcome === 'pending'
          ? failure(error)
          : { category: 'none' as Category, sqlstate: null };
      if (
        error === undefined &&
        httpStatus !== null &&
        expectedStatus !== null &&
        httpStatus !== expectedStatus
      )
        result.category = 'http-status';
      if (
        operation === 'assertion' &&
        outcome === 'failed' &&
        result.category === 'unknown'
      )
        result.category = 'assertion';
      const event = functionalEvidenceSchema.parse({
        sequence: ++this.sequence,
        ordinal,
        stage,
        operation,
        outcome: result.category === 'http-status' ? 'failed' : outcome,
        httpStatus,
        expectedStatus,
        ...result,
        ...before,
        ...measurement,
      });
      this.sink(JSON.stringify(event) + '\n');
    } catch {
      this.fault = true;
    }
  }
  start(ordinal: number) {
    this.ordinal = ordinal;
    this.stage = 'setup';
    this.record('test', 'setup', 'started', null, this.state());
  }
  caseFailure(errors: readonly unknown[] | undefined) {
    if (errors?.length)
      this.record('test', this.stage, 'failed', null, this.state(), errors[0]);
  }
  async perform<T>(
    operation: Operation,
    stage: Stage,
    expected: number | null,
    action: () => Promise<T>,
  ): Promise<T> {
    const before = this.state(),
      ordinal = this.ordinal,
      started = this.now();
    this.stage = stage;
    this.record(operation, stage, 'started', expected, before);
    try {
      const context: RequestTiming | undefined =
        stage === 'cleanup' &&
        this.detailed(ordinal) &&
        !this.storage.getStore()
          ? {
              ordinal,
              id: null,
              operation,
              started,
              expired: false,
              transactionAt: null,
              active: new Map(),
            }
          : undefined;
      const result = await (context
        ? this.storage.run(context, action)
        : action());
      // Retain the initiating ordinal if a timed-out request settles during a later test.
      const activeOrdinal = this.ordinal;
      this.ordinal = ordinal;
      this.record(
        operation,
        stage,
        'completed',
        expected,
        before,
        undefined,
        safeStatus(own(result, 'status')),
        { durationMs: this.elapsed(started) },
      );
      this.ordinal = activeOrdinal;
      if (activeOrdinal === ordinal)
        this.stage = stage === 'cleanup' ? 'cleanup' : 'assertion';
      return result;
    } catch (error) {
      const activeOrdinal = this.ordinal;
      this.ordinal = ordinal;
      this.record(
        operation,
        stage,
        'failed',
        expected,
        before,
        error,
        safeStatus(own(error, 'status')) ??
          safeStatus(own(own(error, 'response'), 'status')),
        { durationMs: this.elapsed(started) },
      );
      this.ordinal = activeOrdinal;
      if (
        ['post', 'get', 'list', 'patch', 'delete'].includes(operation) &&
        failure(error).category === 'timeout'
      )
        this.clientTimeout(
          ordinal,
          operation === 'list' ? 'get' : operation,
          started,
        );
      throw error;
    }
  }
  wrap<T extends Registry>(registry: T): T {
    this.registry = registry;
    const observed = new Set([
      'create',
      'post',
      'listed',
      'missingId',
      'cleanup',
      'assertClean',
    ]);
    return new Proxy(registry, {
      get: (target, key) => {
        const value: unknown = Reflect.get(target, key, target);
        if (typeof value !== 'function') return value;
        if (typeof key !== 'string' || !observed.has(key))
          return value.bind(target);
        // assertClean is synchronous; preserve that contract and its original error.
        if (key === 'assertClean')
          return () => {
            try {
              return value.call(target);
            } catch (error) {
              this.record(
                'assertClean',
                'cleanup',
                'failed',
                null,
                this.state(),
                error,
              );
              throw error;
            }
          };
        const operation = key as Operation;
        const stage: Stage =
          key === 'cleanup'
            ? 'cleanup'
            : key === 'missingId'
              ? 'setup'
              : key === 'listed'
                ? 'request'
                : 'create';
        return (...args: unknown[]) =>
          this.perform(
            operation,
            stage,
            key === 'create' ? 201 : key === 'post' ? 400 : null,
            () => value.apply(target, args),
          );
      },
    });
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    try {
      for (const detach of this.detach.reverse()) detach();
      this.storage.disable();
      this.dispose();
    } catch {
      this.fault = true;
    }
    if (this.fault) throw new Error('E2E_FUNCTIONAL_EVIDENCE_FAILED');
  }
}

export async function createKnowledgeEvidence(config: {
  runId: string;
  privateDirectory: string;
}): Promise<KnowledgeEvidence> {
  const context = requirePrivateWorkerContext();
  if (
    context.runId !== config.runId ||
    context.privateDirectory !== config.privateDirectory
  )
    throw new Error('E2E_FUNCTIONAL_EVIDENCE_REJECTED');
  await checkPathTree(context.privateDirectory);
  const fd = openSync(
    join(context.privateDirectory, 'knowledge-functional-evidence.jsonl'),
    'wx',
    0o600,
  );
  return new KnowledgeEvidence(
    (line) => {
      const bytes = Buffer.from(line);
      for (let offset = 0; offset < bytes.length;) {
        const written = writeSync(fd, bytes, offset, bytes.length - offset);
        if (written <= 0) throw new Error('E2E_FUNCTIONAL_EVIDENCE_FAILED');
        offset += written;
      }
    },
    () => closeSync(fd),
  );
}
