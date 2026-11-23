import { closeSync, openSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { requirePrivateWorkerContext } from '../../src/config/application-config.js';
import { checkPathTree } from '../../scripts/postgres/isolation.mjs';

const stages = ['setup', 'create', 'request', 'assertion', 'cleanup'] as const;
const operations = [
  'test',
  'create',
  'post',
  'get',
  'list',
  'listed',
  'missingId',
  'cleanup',
  'assertClean',
  'assertion',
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
  outcome: z.enum(['started', 'completed', 'failed']),
  httpStatus: status,
  expectedStatus: status,
  category: z.enum(categories),
  sqlstate: z.enum(sqlstates).nullable(),
  fixtureInvalidated: z.boolean(),
  fixtureRegistered: z.boolean(),
});
export type FunctionalEvidence = z.infer<typeof functionalEvidenceSchema>;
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
  ordinal = 0;
  constructor(
    private readonly sink: (line: string) => void,
    private readonly dispose: () => void = () => {},
  ) {}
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
  ) {
    if (this.closed) return;
    try {
      const result =
        outcome === 'failed'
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
        ordinal: this.ordinal,
        stage,
        operation,
        outcome: result.category === 'http-status' ? 'failed' : outcome,
        httpStatus,
        expectedStatus,
        ...result,
        ...before,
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
      ordinal = this.ordinal;
    this.stage = stage;
    this.record(operation, stage, 'started', expected, before);
    try {
      const result = await action();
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
      );
      this.ordinal = activeOrdinal;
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
