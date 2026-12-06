import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { vi } from 'vitest';
import { initializeRuntimeDataSource } from '../database/database-diagnostics.js';

import {
  assertE2eBootstrapAuthorization,
  createE2eConfigOptions,
  createRuntimeConfigOptions,
  parseE2eApplicationConfig,
} from './application-config.js';

const loadConfiguration = ConfigModule.forRoot.bind(ConfigModule);
const configRoot = vi.fn<typeof ConfigModule.forRoot>();
const databaseRoot = vi.fn<typeof TypeOrmModule.forRootAsync>();
const initialize = vi.fn<DataSource['initialize']>();

const files = vi.hoisted(() => ({ read: vi.fn(), readSync: vi.fn(), exists: vi.fn() }));
vi.mock('node:fs/promises', async (original) => ({
  ...await original<typeof import('node:fs/promises')>(), readFile: files.read,
}));
vi.mock('node:fs', async (original) => ({
  ...await original<typeof import('node:fs')>(),
  readFileSync: files.readSync,
  existsSync: files.exists,
}));

function candidate() {
  const runId = 'a'.repeat(32);
  const privateDirectory = join(tmpdir(), `jarvis-e2e-${runId}`);
  return {
    schemaVersion: 1, mode: 'e2e', runId, privateDirectory, nodeEnv: 'test',
    database: {
      host: '127.0.0.1', port: 55433, database: 'jarvis_core',
      username: 'jarvis_app', passwordFile: join(privateDirectory, 'app.secret'),
    },
    applicationName: `je2e-${runId.slice(0, 8)}-${'b'.repeat(32)}`,
  };
}

describe('explicit application composition', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    files.read.mockRejectedValue(new Error('FORBIDDEN_UNIT_FILE_READ'));
    files.readSync.mockImplementation(() => { throw new Error('FORBIDDEN_UNIT_FILE_READ'); });
    files.exists.mockImplementation(() => { throw new Error('FORBIDDEN_UNIT_FILE_READ'); });
    configRoot.mockResolvedValue({ module: ConfigModule });
    databaseRoot.mockReturnValue({ module: TypeOrmModule });
    initialize.mockRejectedValue(new Error('FORBIDDEN_UNIT_CONNECTION'));
    vi.spyOn(ConfigModule, 'forRoot').mockImplementation(configRoot);
    vi.spyOn(TypeOrmModule, 'forRootAsync').mockImplementation(databaseRoot);
    vi.spyOn(DataSource.prototype, 'initialize').mockImplementation(initialize);
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

  function expectNoEffects() {
    expect(configRoot).not.toHaveBeenCalled();
    expect(databaseRoot).not.toHaveBeenCalled();
    expect(initialize).not.toHaveBeenCalled();
    expect(files.read).not.toHaveBeenCalled();
    expect(files.readSync).not.toHaveBeenCalled();
    expect(files.exists).not.toHaveBeenCalled();
  }

  it('imports AppModule and DatabaseModule without environment, file or connection effects', async () => {
    await import('../app.module.js');
    await import('../database/database.module.js');
    expectNoEffects();
  });

  it('refuses bare AppModule composition without relying on Vitest setup', async () => {
    const { AppModule } = await import('../app.module.js');
    await expect(Test.createTestingModule({ imports: [AppModule] }).compile())
      .rejects.toThrow('APPLICATION_COMPOSITION_REQUIRED');
    expectNoEffects();
  });

  it('explicitly composes the real runtime modules with unchanged configuration options', async () => {
    const { AppModule } = await import('../app.module.js');
    const { HealthModule } = await import('../health/health.module.js');
    const { KnowledgeModule } = await import('../knowledge/knowledge.module.js');
    const { ApiAuthModule } = await import('../auth/api-auth.module.js');
    const module = AppModule.forRuntime();
    expect(module.imports).toHaveLength(6);
    expect(module.imports?.[2]).toMatchObject({ module: ApiAuthModule });
    const { AnswerGenerationModule } = await import('../answer-generation/answer-generation.module.js');
    expect(module.imports?.slice(3)).toEqual([HealthModule, KnowledgeModule, AnswerGenerationModule]);
    expect(configRoot).toHaveBeenCalledWith(expect.objectContaining({ isGlobal: true, envFilePath: '.env' }));
    expect(databaseRoot).toHaveBeenCalledOnce();
    expect(databaseRoot.mock.calls[0]?.[0].dataSourceFactory).toBe(initializeRuntimeDataSource);
    expect(files.read).not.toHaveBeenCalled();
    expect(initialize).not.toHaveBeenCalled();
  });

  it.each(['relative', 'absolute'])('loads only the configured %s runtime password using a mock', async (kind) => {
    const { DatabaseModule } = await import('../database/database.module.js');
    const passwordFile = kind === 'absolute' ? resolve('unit-only', 'app.secret') : 'unit-only/app.secret';
    files.read.mockResolvedValue('  synthetic-unit-password\n');
    DatabaseModule.forRuntime();
    const factory = databaseRoot.mock.calls[0]?.[0].useFactory;
    expect(factory).toBeTypeOf('function');
    const options = await factory!(new ConfigService({
      DATABASE_PASSWORD_FILE: passwordFile, DATABASE_HOST: 'runtime.invalid',
      DATABASE_PORT: 5432, DATABASE_USER: 'jarvis_app', DATABASE_NAME: 'jarvis_core', NODE_ENV: 'development',
    }));
    expect(files.read).toHaveBeenCalledExactlyOnceWith(resolve(passwordFile), 'utf8');
    expect(options).toMatchObject({ host: 'runtime.invalid', password: 'synthetic-unit-password', logging: ['error', 'warn'] });
    expect(initialize).not.toHaveBeenCalled();
  });

  it('retains rejection of empty runtime password files without connecting', async () => {
    const { DatabaseModule } = await import('../database/database.module.js');
    files.read.mockResolvedValue(' \n');
    DatabaseModule.forRuntime();
    const factory = databaseRoot.mock.calls[0]?.[0].useFactory;
    await expect(factory!(new ConfigService({ DATABASE_PASSWORD_FILE: 'unit-only/empty.secret' })))
      .rejects.toThrow('The database password file is empty.');
    expect(initialize).not.toHaveBeenCalled();
  });

  it('preserves runtime Zod validation and defaults', () => {
    const validate = createRuntimeConfigOptions().validate!;
    expect(validate({
      API_AUTH_TOKEN_FILE: 'unit-only/api-token.txt',
      DATABASE_HOST: 'runtime.invalid', DATABASE_PORT: '5432',
      DATABASE_NAME: 'jarvis_core', DATABASE_USER: 'jarvis_app', DATABASE_PASSWORD_FILE: 'unit-only/app.secret',
    })).toMatchObject({ NODE_ENV: 'development', PORT: 3000, DATABASE_PORT: 5432 });
    expect(() => validate({ NODE_ENV: 'test' })).toThrow();
    expectNoEffects();
  });

  it.each([
    ['missing', () => undefined],
    ['incomplete', () => ({ mode: 'e2e' })],
    ['unexpected field', () => ({ ...candidate(), password: 'never-echo-this-unit-value' })],
    ['host', () => { const c = candidate(); c.database.host = 'principal.invalid'; return c; }],
    ['port', () => { const c = candidate(); c.database.port = 5432; return c; }],
    ['user', () => { const c = candidate(); c.database.username = 'jarvis_admin'; return c; }],
    ['database', () => { const c = candidate(); c.database.database = 'other'; return c; }],
    ['external password', () => { const c = candidate(); c.database.passwordFile = join(tmpdir(), 'outside.secret'); return c; }],
    ['external directory', () => ({ ...candidate(), privateDirectory: tmpdir() })],
    ['version', () => ({ ...candidate(), schemaVersion: 2 })],
    ['application identity', () => ({ ...candidate(), applicationName: `je2e-${'c'.repeat(8)}-${'b'.repeat(32)}` })],
  ])('rejects invalid E2E %s before I/O or module registration', async (_name, input) => {
    const { AppModule } = await import('../app.module.js');
    const { DatabaseModule } = await import('../database/database.module.js');
    expect(() => AppModule.forE2e(input())).toThrow('E2E_CONFIGURATION_INVALID');
    expect(() => DatabaseModule.forE2e(input())).toThrow('E2E_CONFIGURATION_INVALID');
    expectNoEffects();
  });

  it.each([undefined, null, true, { attested: true }, { issuedAt: 1, expiresAt: Number.MAX_SAFE_INTEGER }])
  ('rejects absent or fabricated bootstrap authorization: %j', async (authorization) => {
    const { AppModule } = await import('../app.module.js');
    const { DatabaseModule } = await import('../database/database.module.js');
    expect(() => AppModule.forE2e(candidate(), authorization)).toThrow('E2E_BOOTSTRAP_NOT_ATTESTED');
    expect(() => DatabaseModule.forE2e(candidate(), authorization)).toThrow('E2E_BOOTSTRAP_NOT_ATTESTED');
    expectNoEffects();
  });

  it('does not treat NODE_ENV or an environment attestation flag as authorization', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('JARVIS_E2E_ATTESTED', 'true');
    const { AppModule } = await import('../app.module.js');
    expect(() => AppModule.forE2e(candidate())).toThrow('E2E_BOOTSTRAP_NOT_ATTESTED');
    expect(() => assertE2eBootstrapAuthorization({ attested: true })).toThrow('E2E_BOOTSTRAP_NOT_ATTESTED');
    expectNoEffects();
  });

  it('ignores conflicting ambient and validator-supplied values in E2E configuration', () => {
    vi.stubEnv('DATABASE_HOST', 'principal.invalid');
    vi.stubEnv('DATABASE_PORT', '5432');
    vi.stubEnv('DATABASE_PASSWORD_FILE', 'must-not-be-read.secret');
    const input = candidate();
    const options = createE2eConfigOptions(input);
    input.database.port = 5432;
    expect(options).toMatchObject({ ignoreEnvFile: true, validatePredefined: false, skipProcessEnv: true });
    expect(options.envFilePath).toBeUndefined();
    expect(options.validate!({ DATABASE_USER: 'jarvis_admin', DATABASE_HOST: 'principal.invalid' })).toEqual({
      NODE_ENV: 'test', PORT: 3000, DATABASE_HOST: '127.0.0.1', DATABASE_PORT: 55433,
      DATABASE_NAME: 'jarvis_core', DATABASE_USER: 'jarvis_app', DATABASE_PASSWORD_FILE: candidate().database.passwordFile,
    });
    expectNoEffects();
  });

  it('reports only a sanitized error for malformed configuration', () => {
    expect(() => parseE2eApplicationConfig({ password: 'never-echo-this-unit-value' }))
      .toThrowError(new Error('E2E_CONFIGURATION_INVALID'));
    expectNoEffects();
  });

  it('provides explicit values through the real ConfigService despite conflicting process.env', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('PORT', '9999');
    vi.stubEnv('DATABASE_HOST', 'principal.invalid');
    vi.stubEnv('DATABASE_PORT', '5432');
    vi.stubEnv('DATABASE_NAME', 'principal');
    vi.stubEnv('DATABASE_USER', 'jarvis_admin');
    vi.stubEnv('DATABASE_PASSWORD_FILE', 'must-not-be-read.secret');
    // Only ConfigModule, with filesystem methods blocked. No application,
    // datasource or bootstrap permit is created by this integration unit test.
    const module = await Test.createTestingModule({
      imports: [loadConfiguration(createE2eConfigOptions(candidate()))],
    }).compile();
    try {
      const config = module.get(ConfigService);
      expect(config.get('DATABASE_HOST')).toBe('127.0.0.1');
      expect(config.get('DATABASE_PORT')).toBe(55433);
      expect(config.get('DATABASE_USER')).toBe('jarvis_app');
      expect(config.get('DATABASE_PASSWORD_FILE')).toBe(candidate().database.passwordFile);
      expect(config.get('NODE_ENV')).toBe('test');
      expect(process.env.DATABASE_HOST).toBe('principal.invalid');
      expectNoEffects();
    } finally {
      await module.close();
    }
  });
});
