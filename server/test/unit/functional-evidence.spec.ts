import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
