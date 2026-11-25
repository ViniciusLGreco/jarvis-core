import {
  Controller,
  Get,
  type INestApplication,
  type LoggerService,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { randomBytes } from 'node:crypto';
import { inspect } from 'node:util';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { QueryFailedError, TypeORMError } from 'typeorm';
import {
  ApiAuthModule,
  ApiTokenVerifier,
  E2E_API_AUTHORIZATION,
} from './api-auth.module.js';
import { HealthModule } from '../health/health.module.js';
import { KnowledgeController } from '../knowledge/knowledge.controller.js';
import { KnowledgeService } from '../knowledge/knowledge.service.js';
import { KnowledgeSource } from '../knowledge/entities/knowledge-source.entity.js';
import { configureHttpApp } from '../http-setup.js';

const files = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('node:fs/promises', async (original) => ({
  ...(await original<typeof import('node:fs/promises')>()),
  readFile: files.read,
}));

@Controller('future')
class FutureController {
  @Get()
  get() {
    return { protected: true };
  }
}

const id = '0e791ac1-adc5-4bf4-853e-15d235d21d46';
const payload = {
  title: 'Synthetic knowledge',
  content: 'Synthetic content',
  sourceType: 'note',
};
const configuredPath = 'unit-only/api-token.txt';

describe('single-owner API authentication (local HTTP, no database)', () => {
  let app: INestApplication<App> | undefined;
  let token: string;
  let invalidToken: string;
  let logs: unknown[][];
  let record: Record<string, unknown>;
  const repository = {
    create: vi.fn(),
    save: vi.fn(),
    findAndCount: vi.fn(),
    findOneBy: vi.fn(),
    findOne: vi.fn(),
    softDelete: vi.fn(),
    manager: { transaction: vi.fn() },
  };

  beforeEach(() => {
    vi.resetAllMocks();
    token = randomBytes(32).toString('base64url');
    invalidToken = randomBytes(32).toString('base64url');
    files.read.mockResolvedValue(`${token}\n`);
    logs = [];
    record = {
      ...payload,
      id,
      tags: [],
      metadata: {},
      sourceUrl: null,
      deletedAt: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    };
    repository.create.mockImplementation((input) => ({ ...record, ...input }));
    repository.save.mockImplementation((input) => Promise.resolve(input));
    repository.findAndCount.mockResolvedValue([[record], 1]);
    repository.findOneBy.mockResolvedValue(record);
    repository.findOne.mockResolvedValue(record);
    repository.softDelete.mockResolvedValue({ affected: 1 });
    repository.manager.transaction.mockImplementation((action) =>
      action({ getRepository: () => repository }),
    );
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  async function start(mode: 'runtime' | 'e2e' = 'runtime') {
    const module = await Test.createTestingModule({
      imports: [
        mode === 'runtime'
          ? ApiAuthModule.forRuntime()
          : ApiAuthModule.forE2e(),
        HealthModule,
      ],
      controllers: [KnowledgeController, FutureController],
      providers: [
        KnowledgeService,
        { provide: getRepositoryToken(KnowledgeSource), useValue: repository },
      ],
    })
      .overrideProvider(ConfigService)
      .useValue(new ConfigService({ API_AUTH_TOKEN_FILE: configuredPath }))
      .compile();
    const logger: LoggerService = {
      log: (...args: unknown[]) => logs.push(args),
      error: (...args: unknown[]) => logs.push(args),
      warn: (...args: unknown[]) => logs.push(args),
    };
    const application = module.createNestApplication<INestApplication<App>>({
      logger,
    });
    app = application;
    configureHttpApp(application);
    await application.init();
    return application;
  }

  it.each(['missing', 'invalid', 'basic', 'query', 'cookie'])(
    'rejects %s credentials on every Knowledge method before repository access',
    async (mode) => {
      const server = (await start()).getHttpServer();
      const calls = [
        () => request(server).post('/api/v1/knowledge').send(payload),
        () => request(server).get('/api/v1/knowledge'),
        () => request(server).get(`/api/v1/knowledge/${id}`),
        () =>
          request(server)
            .patch(`/api/v1/knowledge/${id}`)
            .send({ title: 'Changed' }),
        () => request(server).delete(`/api/v1/knowledge/${id}`),
      ];
      for (const create of calls) {
        const call = create();
        if (mode === 'invalid')
          call.set('Authorization', `Bearer ${invalidToken}`);
        if (mode === 'basic') call.set('Authorization', `Basic ${token}`);
        if (mode === 'query') call.query({ token });
        if (mode === 'cookie') call.set('Cookie', `token=${token}`);
        const response = await call.expect(401);
        expect(response.headers['www-authenticate']).toBe('Bearer');
        expect(response.body).toEqual({
          statusCode: 401,
          message: 'Unauthorized',
        });
        expect(response.text).not.toContain(token);
        expect(response.text).not.toContain(invalidToken);
      }
      for (const method of Object.values(repository).filter(
        (value) => typeof value === 'function',
      ))
        expect(method).not.toHaveBeenCalled();
      expect(repository.manager.transaction).not.toHaveBeenCalled();
      const output = inspect(logs, { depth: 10 });
      expect(output).not.toContain(token);
      expect(output).not.toContain(invalidToken);
    },
  );

  it('preserves authorized create, pagination, detail, partial update and soft-delete contracts', async () => {
    const client = request
      .agent((await start()).getHttpServer())
      .set('Authorization', `Bearer ${token}`);
    expect(() => app!.get(E2E_API_AUTHORIZATION)).toThrow();
    const created = await client
      .post('/api/v1/knowledge')
      .send(payload)
      .expect(201);
    expect(created.body).toMatchObject({ ...payload, id });
    const listed = await client
      .get('/api/v1/knowledge?page=1&limit=20')
      .expect(200);
    expect(listed.body.pagination).toEqual({
      page: 1,
      limit: 20,
      total: 1,
      totalPages: 1,
    });
    expect(listed.body.items[0]).toMatchObject({ id, title: payload.title });
    expect(listed.body.items[0]).not.toHaveProperty('content');
    expect(listed.body.items[0]).not.toHaveProperty('metadata');
    await client
      .get(`/api/v1/knowledge/${id}`)
      .expect(200)
      .expect(created.body);
    const updated = await client
      .patch(`/api/v1/knowledge/${id}`)
      .send({ title: 'Changed' })
      .expect(200);
    expect(updated.body).toMatchObject({
      title: 'Changed',
      content: payload.content,
    });
    await client.delete(`/api/v1/knowledge/${id}`).expect(204).expect('');
    expect(repository.softDelete).toHaveBeenCalledOnce();
    expect(repository.manager.transaction).toHaveBeenCalledOnce();
    expect(repository.findOne.mock.calls[0]?.[0]).toMatchObject({
      lock: { mode: 'pessimistic_write' },
    });
    expect(inspect(logs, { depth: 10 })).not.toContain(token);
  });

  it('preserves authorized validation and not-found responses', async () => {
    const client = request
      .agent((await start()).getHttpServer())
      .set('Authorization', `Bearer ${token}`);
    await client.get('/api/v1/knowledge/invalid-id').expect(400);
    await client.get('/api/v1/knowledge?limit=101').expect(400);
    await client
      .post('/api/v1/knowledge')
      .send({ ...payload, unexpected: true })
      .expect(400);
    await client.patch(`/api/v1/knowledge/${id}`).send({}).expect(400);
    repository.findOneBy.mockResolvedValue(null);
    repository.findOne.mockResolvedValue(null);
    repository.softDelete.mockResolvedValue({ affected: 0 });
    await client.get(`/api/v1/knowledge/${id}`).expect(404);
    await client
      .patch(`/api/v1/knowledge/${id}`)
      .send({ title: 'Changed' })
      .expect(404);
    await client.delete(`/api/v1/knowledge/${id}`).expect(404);
  });

  it('preserves public Health and the absence of its unversioned route', async () => {
    const server = (await start()).getHttpServer();
    await request(server)
      .get('/api/v1/health')
      .expect(200)
      .expect({ status: 'ok' });
    await request(server)
      .get('/api/v1/health')
      .set('Authorization', 'invalid')
      .expect(200)
      .expect({ status: 'ok' });
    await request(server).get('/health').expect(404);
  });

  it('preserves HTTP 500 for an authorized internal failure without logging the bearer credential', async () => {
    const server = (await start()).getHttpServer();
    repository.findAndCount.mockRejectedValue(
      new Error('SYNTHETIC_REPOSITORY_FAILURE'),
    );
    const response = await request(server)
      .get('/api/v1/knowledge')
      .set('Authorization', `Bearer ${token}`)
      .expect(500);
    expect(response.body).toEqual({
      statusCode: 500,
      message: 'Internal server error',
    });
    expect(inspect(logs, { depth: 10 })).not.toContain(token);
    expect(response.text).not.toContain(token);
    expect(inspect(logs, { depth: 10 })).toContain(
      'SYNTHETIC_REPOSITORY_FAILURE',
    );
  });

  it.each(['query', 'typeorm'])(
    'preserves HTTP 500 and safe diagnostics for %s failures without logging private data',
    async (kind) => {
      const server = (await start()).getHttpServer();
      const privateValue = 'SYNTHETIC_PRIVATE_DATABASE_VALUE';
      const driver = Object.assign(new Error(privateValue), {
        code: '23514',
        detail: privateValue,
        hint: privateValue,
        connection: { password: privateValue },
        cause: new Error(privateValue),
      });
      const failure =
        kind === 'query'
          ? new QueryFailedError(
              `SELECT '${privateValue}'`,
              [privateValue],
              driver,
            )
          : new TypeORMError(privateValue);
      repository.findAndCount.mockRejectedValue(failure);
      const response = await request(server)
        .get('/api/v1/knowledge')
        .set('Authorization', `Bearer ${token}`)
        .expect(500);
      expect(response.body).toEqual({
        statusCode: 500,
        message: 'Internal server error',
      });
      const output = inspect(logs, { depth: 10 });
      expect(output).toContain(
        kind === 'query' ? 'code=23514' : 'code=UNKNOWN',
      );
      expect(output).not.toContain(privateValue);
      expect(output).not.toContain(token);
      expect(response.text).not.toContain(privateValue);
      expect(failure.message).toBe(privateValue); // Original error is not mutated.
    },
  );

  it('denies future endpoints by default and rejects duplicate Authorization headers', async () => {
    const server = (await start()).getHttpServer();
    await request(server).get('/api/v1/future').expect(401);
    await request(server)
      .get('/api/v1/future')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    await request(server)
      .get('/api/v1/knowledge')
      .set({ Authorization: [`Bearer ${token}`, `Bearer ${invalidToken}`] })
      .expect(401);
  });

  it('uses the same guard with a fresh in-memory E2E credential, without credential-file I/O', async () => {
    const application = await start('e2e');
    const authorization = application.get<string>(E2E_API_AUTHORIZATION);
    await request(application.getHttpServer())
      .get('/api/v1/knowledge')
      .expect(401);
    await request(application.getHttpServer())
      .get('/api/v1/knowledge')
      .set('Authorization', authorization)
      .expect(200);
    expect(files.read).not.toHaveBeenCalled();
    const other = ApiAuthModule.forE2e().providers?.find(
      (provider) =>
        typeof provider === 'object' &&
        'provide' in provider &&
        provider.provide === E2E_API_AUTHORIZATION,
    );
    expect(other && 'useValue' in other && other.useValue).not.toBe(
      authorization,
    );
  });

  it.each(['missing', 'empty', 'short', 'malformed', 'unreadable'])(
    'fails closed for %s runtime configuration, including NODE_ENV=test',
    async (mode) => {
      const config = {
        getOrThrow: () => {
          if (mode === 'missing') throw new Error(token);
          return configuredPath;
        },
      };
      files.read.mockResolvedValue(
        mode === 'empty'
          ? '\n'
          : mode === 'short'
            ? 'short'
            : `${token}\n${invalidToken}`,
      );
      if (mode === 'unreadable')
        files.read.mockRejectedValue(new Error(`${configuredPath} ${token}`));
      vi.stubEnv('NODE_ENV', 'test');
      try {
        const pending = Test.createTestingModule({
          imports: [ApiAuthModule.forRuntime()],
        })
          .overrideProvider(ConfigService)
          .useValue(config)
          .compile();
        await expect(pending).rejects.toThrowError(
          new Error('API_AUTH_CONFIGURATION_INVALID'),
        );
        await pending.catch((error) => {
          expect(inspect(error)).not.toContain(token);
          expect(inspect(error)).not.toContain(configuredPath);
          expect(error.cause).toBeUndefined();
        });
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );

  it('keeps only a private digest and compares opaque credentials case-sensitively', () => {
    const verifier = new ApiTokenVerifier(token);
    expect(verifier.accepts(`bearer ${token}`)).toBe(true);
    expect(verifier.accepts(`Bearer ${invalidToken}`)).toBe(false);
    expect(verifier.accepts(`Bearer ${token.toUpperCase()}`)).toBe(false);
    expect(verifier.accepts(`Bearer ${token}, ${token}`)).toBe(false);
    expect(inspect(verifier, { showHidden: true })).not.toContain(token);
    expect(Object.keys(verifier)).toEqual([]);
  });
});
