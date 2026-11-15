import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';

import { EXPECTED_IMAGE } from '../../scripts/postgres/contract.mjs';
import { requireAttestedE2eContext, requireE2eContextFromEnvironment } from '../support/e2e-context.js';

const files = vi.hoisted(() => ({ read: vi.fn(), readSync: vi.fn() }));
const initialize = vi.fn<DataSource['initialize']>();
vi.mock('node:fs/promises', async (original) => ({
  ...await original<typeof import('node:fs/promises')>(), readFile: files.read,
}));
vi.mock('node:fs', async (original) => ({
  ...await original<typeof import('node:fs')>(), readFileSync: files.readSync,
}));

describe('closed E2E entry points', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    files.read.mockRejectedValue(new Error('FORBIDDEN_UNIT_READ'));
    files.readSync.mockImplementation(() => { throw new Error('FORBIDDEN_UNIT_READ'); });
    initialize.mockRejectedValue(new Error('FORBIDDEN_UNIT_CONNECTION'));
    vi.spyOn(DataSource.prototype, 'initialize').mockImplementation(initialize);
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

  function expectNoEffects() {
    expect(files.read).not.toHaveBeenCalled();
    expect(files.readSync).not.toHaveBeenCalled();
    expect(initialize).not.toHaveBeenCalled();
  }

  it('rejects missing context before reading any file', () => {
    expect(() => requireE2eContextFromEnvironment({})).toThrow('E2E_CONTEXT_REQUIRED');
    expectNoEffects();
  });

  it('does not open a supplied path or trust inherited test flags and database values', () => {
    expect(() => requireE2eContextFromEnvironment({
      JARVIS_E2E_CONTEXT_FILE: 'must-not-be-read.env', NODE_ENV: 'test',
      JARVIS_E2E_ATTESTED: 'true', DATABASE_HOST: 'principal.invalid', DATABASE_PORT: '5432',
    })).toThrow('E2E_CONTEXT_NOT_ATTESTED');
    expectNoEffects();
  });

  it.each([undefined, {}, { state: 'preparing' }, { state: 'ready', attested: true }])
  ('rejects absent or incomplete candidate %# before I/O', (input) => {
    expect(() => requireAttestedE2eContext(input)).toThrow('E2E_CONTEXT_INVALID');
    expectNoEffects();
  });

  it('refuses even a complete local candidate until real attestation is implemented', () => {
    const runId = 'a'.repeat(32);
    const project = `jarvis-e2e-${runId}`;
    const directory = join(tmpdir(), project);
    expect(() => requireAttestedE2eContext({
      schemaVersion: 1, purpose: 'jarvis-e2e', runId, project,
      provisionProject: `jarvis-validation-${runId}`, host: '127.0.0.1', port: 55433,
      database: 'jarvis_core', privateDirectory: directory, image: EXPECTED_IMAGE,
      state: 'ready', containerId: 'b'.repeat(64), volume: `${project}_provision_data`,
      network: { id: 'c'.repeat(64), name: `${project}_default` },
      imageId: `sha256:${'d'.repeat(64)}`, systemIdentifier: '123456789',
      credentials: { app: join(directory, 'app.secret') },
      sourceHashes: {
        'compose.provision.yaml': 'e'.repeat(64),
        'infra/postgres/init/10-provision.sh': 'e'.repeat(64),
        'infra/postgres/sql/provision.sql': 'e'.repeat(64),
        'infra/postgres/sql/verify.sql': 'e'.repeat(64),
      },
      broker: { host: '127.0.0.1', port: 55434, capabilityFile: join(directory, 'broker.capability') },
    })).toThrow('E2E_CONTEXT_NOT_ATTESTED');
    expectNoEffects();
  });

  it('rejects the mandatory setup independently of the Vitest configuration', async () => {
    vi.stubEnv('JARVIS_E2E_CONTEXT_FILE', '');
    await expect(import('../setup-e2e.js')).rejects.toThrow('E2E_CONTEXT_REQUIRED');
    expectNoEffects();
  });

  it('rejects direct configuration import before E2E test files are loaded', async () => {
    vi.stubEnv('JARVIS_E2E_CONTEXT_FILE', '');
    await expect(import('../../vitest.config.e2e.js')).rejects.toThrow('E2E_CONTEXT_REQUIRED');
    expectNoEffects();
  });

  const runner = fileURLToPath(new URL('../../scripts/e2e/run.mjs', import.meta.url));
  function run(arguments_: string[]) {
    // Only a controlled Node child running the closed script. No inherited
    // DATABASE/PG/Docker configuration, NODE_OPTIONS or executable search path.
    return spawnSync(process.execPath, [runner, ...arguments_], {
      encoding: 'utf8', timeout: 10000, windowsHide: true,
      env: { SystemRoot: process.env.SystemRoot, PATH: '', NODE_ENV: 'test' },
    });
  }

  it.each([
    [], ['--authorize-execution'],
    ['--authorize-execution', '--port', '55433', '--cleanup-on-success'],
  ].map((arguments_) => ({ arguments_ })))('keeps execution closed even with authorization arguments %#', ({ arguments_ }) => {
    const result = run(arguments_);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('E2E_ORCHESTRATOR_NOT_OPERATIONAL');
    expect(result.stdout).toBe('');
    expectNoEffects();
  });

  it.each([
    ['--port', '5432'], ['--host', 'synthetic-sensitive-argument'],
    ['--timeout-seconds', '0'], ['synthetic-sensitive-argument'],
  ].map((arguments_) => ({ arguments_ })))('rejects invalid runner arguments without echoing values %#', ({ arguments_ }) => {
    const result = run(arguments_);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('E2E_ARGUMENTS_INVALID');
    expect(result.stderr).not.toContain('synthetic-sensitive-argument');
    expectNoEffects();
  });

  it('provides help without enabling execution', () => {
    const result = run(['--help']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('E2E_ORCHESTRATOR_NOT_OPERATIONAL');
    expect(result.stderr).toBe('');
    expectNoEffects();
  });
});
