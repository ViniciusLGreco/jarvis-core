import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type {
  BrokerModule,
  PoolTimingStage,
} from '../../scripts/postgres/isolation.mjs';
import { mkdir, readFile, unlink, rmdir } from 'node:fs/promises';
import { vi } from 'vitest';
import { KnowledgeFixtures } from '../support/fixtures.js';
import {
  KnowledgeEvidence,
  createKnowledgeEvidence,
  functionalEvidenceSchema,
  type FunctionalEvidence,
} from '../support/functional-evidence.js';

const privateContext = vi.hoisted(() =>
  vi.fn<() => { runId: string; privateDirectory: string }>(() => {
    throw new Error('ATTESTATION_FAILED');
  }),
);
vi.mock('../../src/config/application-config.js', async (original) => ({
  ...(await original<
    typeof import('../../src/config/application-config.js')
  >()),
  requirePrivateWorkerContext: privateContext,
}));

const secret = 'synthetic-sensitive-message-payload-token';
function fixture(sink?: (line: string) => void) {
  const lines: string[] = [],
    evidence = new KnowledgeEvidence(
      sink ??
        ((line) => {
          lines.push(line);
        }),
    );
  const id = randomUUID();
  const io = {
    post: vi.fn(async () => ({ status: 201, body: { id, payload: secret } })),
    get: vi.fn(async () => ({ status: 404, body: {} })),
    list: vi.fn(async () => ({ status: 200, body: {} })),
    softDelete: vi.fn(async () => ({ affected: 1 })),
  };
  const registry = new KnowledgeFixtures('a'.repeat(32), io),
    observed = evidence.wrap(registry);
  evidence.start(1);
  return {
    evidence,
    observed,
    registry,
    io,
    id,
    lines,
    events: () =>
      lines.map((line) => functionalEvidenceSchema.parse(JSON.parse(line))),
  };
}

describe('bounded safe Knowledge harness evidence', () => {
  it('records HTTP status without a response body and retains fixture registration and declaration ordinals', async () => {
    const f = fixture();
    const response = await f.observed.create({});
    expect((response.body as { id?: string }).id).toBe(f.id);
    f.evidence.start(3);
    await f.observed.missingId();
    expect(
      f
        .events()
        .find((e) => e.operation === 'create' && e.outcome === 'completed'),
    ).toMatchObject({ ordinal: 1, httpStatus: 201, expectedStatus: 201 });
    expect(f.events().find((e) => e.ordinal === 3)).toMatchObject({
      fixtureRegistered: true,
      fixtureInvalidated: false,
    });
    expect(f.lines.join('')).not.toContain(secret);
    expect(f.lines.join('')).not.toContain(f.id);
    await f.observed.cleanup();
    f.observed.assertClean();
    f.evidence.close();
    expect(f.io.softDelete).toHaveBeenCalledExactlyOnceWith(f.id);
  });
  it('observes an unexpected numeric status without changing the returned response or its functional assertions', async () => {
    const f = fixture();
    const response = { status: 500, body: { message: secret } };
    expect(
      await f.evidence.perform('get', 'request', 404, async () => response),
    ).toBe(response);
    expect(f.events().at(-1)).toMatchObject({
      outcome: 'failed',
      httpStatus: 500,
      expectedStatus: 404,
      category: 'http-status',
    });
    expect(f.lines.join('')).not.toContain(secret);
    f.evidence.close();
  });
  it('keeps the first request timeout before subsequent invalid-fixture refusals', async () => {
    const f = fixture(),
      first = Object.assign(new Error(secret), {
        code: 'ECONNABORTED',
        timeout: 5000,
      });
    f.io.post.mockImplementationOnce(() =>
      f.evidence.perform('post', 'create', 201, async () => {
        throw first;
      }),
    );
    await expect(f.observed.create({})).rejects.toThrow(
      'E2E_FIXTURE_CREATE_FAILED',
    );
    f.evidence.start(2);
    await expect(f.observed.create({})).rejects.toThrow(
      'E2E_FIXTURE_CLEANUP_PENDING',
    );
    const failures = f.events().filter((e) => e.outcome === 'failed');
    expect(failures[0]).toMatchObject({
      ordinal: 1,
      operation: 'post',
      category: 'timeout',
      fixtureInvalidated: false,
    });
    expect(failures.at(-1)).toMatchObject({
      ordinal: 2,
      category: 'fixture-cleanup',
      fixtureInvalidated: true,
    });
    expect(f.io.post).toHaveBeenCalledOnce();
    expect(f.lines.join('')).not.toContain(secret);
    f.evidence.close();
  });
  it('preserves SQLSTATE only from the closed allowlist before a later cleanup failure', async () => {
    const f = fixture(),
      error = Object.assign(new Error(secret), {
        driverError: { code: '42501', query: secret },
      });
    await expect(
      f.evidence.perform('get', 'request', 404, async () => {
        throw error;
      }),
    ).rejects.toBe(error);
    await f.observed.create({});
    f.io.softDelete.mockRejectedValueOnce(new Error(secret));
    await expect(f.observed.cleanup()).rejects.toThrow(
      'E2E_FIXTURE_CLEANUP_FAILED',
    );
    const failures = f.events().filter((e) => e.outcome === 'failed');
    expect(failures[0]).toMatchObject({
      category: 'database-permission',
      sqlstate: '42501',
    });
    expect(failures[1]).toMatchObject({
      category: 'fixture-cleanup',
      sqlstate: null,
    });
    expect(f.registry.pendingIds).toEqual([f.id]);
    expect(f.lines.join('')).not.toContain(secret);
    f.evidence.close();
  });
  it('never invokes error accessors or serializes arbitrary SQLSTATE-like values', async () => {
    const f = fixture(),
      getter = vi.fn(() => {
        throw new Error(secret);
      });
    const error = Object.defineProperties(
      {},
      Object.fromEntries(
        ['code', 'message', 'name', 'driverError', 'response', 'status'].map(
          (key) => [key, { get: getter }],
        ),
      ),
    );
    await expect(
      f.evidence.perform('get', 'request', 404, async () => {
        throw error;
      }),
    ).rejects.toBe(error);
    await expect(
      f.evidence.perform('get', 'request', 404, async () => {
        throw { code: 'TOKEN', payload: secret };
      }),
    ).rejects.toBeDefined();
    expect(getter).not.toHaveBeenCalled();
    expect(
      f
        .events()
        .filter((e) => e.outcome === 'failed')
        .every((e) => e.category === 'unknown' && e.sqlstate === null),
    ).toBe(true);
    expect(f.lines.join('')).not.toContain(secret);
    f.evidence.close();
  });
  it('does not replace the primary failure when persistence fails and reports evidence loss on close', async () => {
    const f = fixture(() => {
        throw new Error(secret);
      }),
      primary = new Error(secret);
    await expect(
      f.evidence.perform('assertion', 'assertion', null, async () => {
        throw primary;
      }),
    ).rejects.toBe(primary);
    expect(() => f.evidence.close()).toThrow('E2E_FUNCTIONAL_EVIDENCE_FAILED');
  });
  it('keeps a late completion associated with its initiating ordinal', async () => {
    const f = fixture();
    let complete!: (value: { status: number }) => void;
    const pending = f.evidence.perform(
      'get',
      'request',
      404,
      () =>
        new Promise((ok) => {
          complete = ok;
        }),
    );
    f.evidence.start(9);
    complete({ status: 404 });
    await pending;
    expect(f.events().at(-1)).toMatchObject({
      ordinal: 1,
      operation: 'get',
      httpStatus: 404,
    });
    expect(f.evidence.ordinal).toBe(9);
    f.evidence.close();
  });
  it('bounds the evidence and rejects additional fields before they could reach a sink', () => {
    const f = fixture();
    for (let i = 0; i < 256; i++) f.evidence.caseFailure([new Error(secret)]);
    expect(f.lines).toHaveLength(256);
    expect(() => f.evidence.close()).toThrow('E2E_FUNCTIONAL_EVIDENCE_FAILED');
    const first = f.events()[0] as FunctionalEvidence;
    expect(
      functionalEvidenceSchema.safeParse({ ...first, payload: secret }).success,
    ).toBe(false);
    expect(
      functionalEvidenceSchema.safeParse({ ...first, sqlstate: 'TOKEN' })
        .success,
    ).toBe(false);
    expect(
      functionalEvidenceSchema.safeParse({ ...first, httpStatus: 99999 })
        .success,
    ).toBe(false);
    expect(f.lines.join('')).not.toContain(secret);
  });
  it('refuses filesystem evidence without the authenticated private worker context', async () => {
    await expect(
      createKnowledgeEvidence({
        runId: 'a'.repeat(32),
        privateDirectory: join(tmpdir(), 'jarvis-e2e-' + 'a'.repeat(32)),
      }),
    ).rejects.toThrow('ATTESTATION_FAILED');
  });
  it('persists only validated lines in an exclusive file bound to the trusted context', async () => {
    const directory = join(
      process.cwd(),
      '.functional-evidence-test-' + randomUUID(),
    );
    const config = { runId: 'a'.repeat(32), privateDirectory: directory };
    await mkdir(directory);
    const path = join(directory, 'knowledge-functional-evidence.jsonl');
    try {
      privateContext.mockReturnValueOnce(config);
      const evidence = await createKnowledgeEvidence(config);
      evidence.start(1);
      evidence.caseFailure([new Error(secret)]);
      evidence.close();
      evidence.close();
      const contents = await readFile(path, 'utf8');
      expect(contents).not.toContain(secret);
      expect(
        contents
          .trim()
          .split('\n')
          .map((line) => functionalEvidenceSchema.parse(JSON.parse(line))),
      ).toHaveLength(2);
      privateContext.mockReturnValueOnce(config);
      await expect(createKnowledgeEvidence(config)).rejects.toMatchObject({
        code: 'EEXIST',
      });
      privateContext.mockReturnValueOnce(config);
      await expect(
        createKnowledgeEvidence({ ...config, runId: 'b'.repeat(32) }),
      ).rejects.toThrow('E2E_FUNCTIONAL_EVIDENCE_REJECTED');
    } finally {
      await unlink(path).catch(() => {});
      await rmdir(directory);
    }
  });
});

describe('monotonic local Knowledge stage measurements', () => {
  function timingFixture() {
    let clock = 0,
      observer!: Parameters<BrokerModule['observeAttestedPool']>[1];
    const lines: string[] = [],
      detach = vi.fn();
    const evidence = new KnowledgeEvidence(
      (line) => {
        lines.push(line);
      },
      () => {},
      {
        now: () => clock,
        observePool: (_pool, callback) => {
          observer = callback;
          return detach;
        },
      },
    );
    const server = createServer(),
      original: unknown = Reflect.get(server, 'emit');
    evidence.attach(server, {});
    evidence.start(1);
    const response = Object.assign(new EventEmitter(), {
      statusCode: 201,
      headersSent: false,
    });
    const emit = () =>
      server.emit(
        'request',
        { method: 'POST' } as IncomingMessage,
        response as unknown as ServerResponse,
      );
    return {
      evidence,
      lines,
      server,
      original,
      response,
      emit,
      detach,
      advance: (ms: number) => {
        clock += ms;
      },
      span: (stage: PoolTimingStage) =>
        observer(stage) as (error?: unknown) => void,
      events: () =>
        lines.map((line) => functionalEvidenceSchema.parse(JSON.parse(line))),
    };
  }
  it('orders pool, fresh identity, attestation, BEGIN, query, COMMIT and HTTP response using a monotonic clock', () => {
    const f = timingFixture();
    f.server.on('request', () => {
      const measure = (stage: PoolTimingStage, elapsed: number) => {
        const done = f.span(stage);
        f.advance(elapsed);
        done();
      };
      measure('pool', 2);
      measure('session-check', 3);
      measure('attestation', 4);
      measure('transaction-begin', 5);
      measure('query', 6);
      measure('commit', 7);
      f.response.emit('finish');
    });
    const wall = vi.spyOn(Date, 'now').mockReturnValue(-999999);
    try {
      f.emit();
    } finally {
      wall.mockRestore();
    }
    expect(
      f
        .events()
        .slice(1)
        .map((e) => [e.operation, e.durationMs]),
    ).toEqual([
      ['pool', 2],
      ['session-check', 3],
      ['attestation', 4],
      ['transaction-begin', 5],
      ['query', 6],
      ['commit', 7],
      ['transaction', 18],
      ['http-response', 27],
    ]);
    expect(f.events().at(-1)).toMatchObject({
      file: 'knowledge',
      ordinal: 1,
      httpStatus: 201,
      pending: false,
      transactionActive: false,
    });
    f.evidence.close();
    expect(Reflect.get(f.server, 'emit')).toBe(f.original);
    expect(f.detach).toHaveBeenCalledOnce();
    expect(f.response.listenerCount('finish')).toBe(0);
    expect(f.response.listenerCount('close')).toBe(0);
  });
  it.each(['pool', 'attestation', 'query'] as const)(
    'keeps timeout and pending %s before its late completion under the original ordinal',
    async (stage) => {
      const f = timingFixture();
      let finish!: () => void;
      f.server.on('request', () => {
        finish = f.span(stage);
      });
      const timeout = Object.assign(new Error(secret), {
        code: 'ECONNABORTED',
        timeout: 5000,
      });
      await expect(
        f.evidence.perform('post', 'create', 201, async () => {
          f.emit();
          f.advance(5000);
          throw timeout;
        }),
      ).rejects.toBe(timeout);
      f.evidence.start(2);
      f.advance(600);
      finish();
      f.response.statusCode = 201;
      f.response.emit('finish');
      const failures = f.events().filter((e) => e.outcome === 'failed');
      expect(failures[0]).toMatchObject({
        operation: 'post',
        category: 'timeout',
        ordinal: 1,
        durationMs: 5000,
      });
      expect(
        failures.find((e) => e.operation === 'client-timeout'),
      ).toMatchObject({
        pending: true,
        pendingStages: [stage],
        durationMs: 5000,
      });
      expect(
        f
          .events()
          .find((e) => e.operation === stage && e.outcome === 'completed'),
      ).toMatchObject({
        ordinal: 1,
        durationMs: 5600,
        clientExpired: true,
        pending: false,
      });
      expect(f.events().at(-1)).toMatchObject({
        ordinal: 1,
        httpStatus: 201,
        durationMs: 5600,
        clientExpired: true,
      });
      expect(f.evidence.ordinal).toBe(2);
      expect(f.lines.join('')).not.toContain(secret);
      f.evidence.close();
    },
  );
  it('does not report a framework failure or a closed socket as a completed HTTP response', () => {
    const f = timingFixture();
    f.server.on('request', () => {
      f.span('query');
    });
    f.emit();
    f.advance(5000);
    f.evidence.caseFailure([new Error(secret)]);
    f.response.emit('close');
    expect(f.events().at(-1)).toMatchObject({
      operation: 'http-response',
      outcome: 'failed',
      httpStatus: null,
      pending: true,
    });
    expect(f.events().some((e) => e.operation === 'client-timeout')).toBe(
      false,
    );
    f.evidence.close();
  });
  it('retains a confirmed open transaction and pending commit at client timeout, then records its late completion', async () => {
    const f = timingFixture();
    let commit!: (error?: unknown) => void;
    f.server.on('request', () => {
      const begin = f.span('transaction-begin');
      f.advance(2);
      begin();
      commit = f.span('commit');
    });
    await expect(
      f.evidence.perform('post', 'create', 201, async () => {
        f.emit();
        f.advance(5000);
        throw { code: 'TIMEOUT' };
      }),
    ).rejects.toMatchObject({ code: 'TIMEOUT' });
    expect(
      f.events().find((e) => e.operation === 'client-timeout'),
    ).toMatchObject({
      pendingStages: ['commit'],
      pending: true,
      transactionActive: true,
    });
    f.advance(10);
    commit();
    expect(f.events().at(-1)).toMatchObject({
      operation: 'transaction',
      durationMs: 5012,
      transactionActive: false,
      clientExpired: true,
    });
    f.evidence.close();
  });
  it('refuses attachment to an ordinary pool and leaves its HTTP server unchanged', () => {
    const server = createServer(),
      original: unknown = Reflect.get(server, 'emit');
    const evidence = new KnowledgeEvidence(() => {});
    expect(() => evidence.attach(server, { driver: { master: {} } })).toThrow(
      'SESSION_MISMATCH',
    );
    expect(Reflect.get(server, 'emit')).toBe(original);
    evidence.close();
  });
  it('shares the native protected pool registry rather than a Vite copy and preserves opt-in isolation', async () => {
    const broker = createRequire(import.meta.url)(
      fileURLToPath(new URL('../../scripts/e2e/broker.mjs', import.meta.url)),
    ) as BrokerModule;
    const raw = {
      query: vi.fn(async () => ({
        rows: [
          {
            username: 'jarvis_app',
            database: 'jarvis_core',
            pid: 123,
            application_name: 'synthetic',
          },
        ],
      })),
      release: vi.fn(),
    };
    const attest = vi.fn(),
      pool = broker.createAttestedPool({ connect: async () => raw }, attest);
    const server = createServer();
    const events: FunctionalEvidence[] = [];
    const evidence = new KnowledgeEvidence((line) => {
      events.push(functionalEvidenceSchema.parse(JSON.parse(line)));
    });
    evidence.attach(server, { driver: { master: pool } });
    evidence.start(1);
    let work!: Promise<void>;
    server.on('request', () => {
      work = (async () => {
        const c = await pool.connect();
        await c.query('SELECT synthetic');
        c.release();
      })();
    });
    server.emit(
      'request',
      { method: 'GET' } as IncomingMessage,
      new EventEmitter() as ServerResponse,
    );
    await work;
    expect(events.filter((e) => e.operation === 'attestation')).toHaveLength(2);
    expect(attest).toHaveBeenCalledTimes(2);
    expect(raw.release).toHaveBeenCalledOnce();
    const count = events.length;
    evidence.close();
    const c = await pool.connect();
    c.release();
    expect(events).toHaveLength(count);
    expect(events.map((e) => JSON.stringify(e)).join('')).not.toContain(
      'synthetic',
    );
  });
});
