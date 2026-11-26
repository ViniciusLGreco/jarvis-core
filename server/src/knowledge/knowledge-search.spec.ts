import 'reflect-metadata';
import { type INestApplication, type LoggerService } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, QueryFailedError } from 'typeorm';
import { inspect } from 'node:util';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { vi } from 'vitest';
import {
  ApiAuthModule,
  E2E_API_AUTHORIZATION,
} from '../auth/api-auth.module.js';
import { configureHttpApp } from '../http-setup.js';
import { KnowledgeSource } from './entities/knowledge-source.entity.js';
import { KnowledgeController } from './knowledge.controller.js';
import { KnowledgeService } from './knowledge.service.js';

// Build actual Postgres SQL with TypeORM metadata; never initialize a connection.
class OfflineDataSource extends DataSource {
  async prepareMetadata() {
    await this.buildMetadatas();
  }
}
const source = new OfflineDataSource({
  type: 'postgres',
  entities: [KnowledgeSource],
  synchronize: false,
  migrationsRun: false,
});
const record: KnowledgeSource = {
  id: '0e791ac1-adc5-4bf4-853e-15d235d21d46',
  title: 'Plano de astronomia',
  content: 'Estudar telescópios no sábado.',
  sourceType: 'note',
  sourceUrl: null,
  tags: [],
  metadata: {},
  createdAt: new Date('2026-11-25T12:00:00Z'),
  updatedAt: new Date('2026-11-25T12:00:00Z'),
  deletedAt: null,
};

beforeAll(async () => {
  await source.prepareMetadata();
});
afterEach(() => vi.restoreAllMocks());

function fixture() {
  const repository = source.getRepository(KnowledgeSource);
  const builder = repository.createQueryBuilder('source');
  const execute = vi
    .spyOn(builder, 'getManyAndCount')
    .mockResolvedValue([[record], 1]);
  const createQuery = vi
    .spyOn(repository, 'createQueryBuilder')
    .mockReturnValue(builder);
  const unfiltered = vi
    .spyOn(repository, 'findAndCount')
    .mockResolvedValue([[record], 1]);
  return {
    repository,
    builder,
    execute,
    createQuery,
    unfiltered,
    service: new KnowledgeService(repository),
  };
}

describe('Knowledge native search SQL contract (no PostgreSQL connection)', () => {
  it.each(['astronomia', 'telescópios', 'astronomia telescópios'])(
    'requests term %s against both title and content and returns the repository summary',
    async (q) => {
      const f = fixture();
      const result = await f.service.findAll({ page: 1, limit: 20, q });
      const [sql, parameters] = f.builder.getQueryAndParameters();
      expect(sql).toContain(
        'coalesce("source"."title", \'\') || \' \' || coalesce("source"."content", \'\')',
      );
      expect(sql).toContain(
        "pg_catalog.plainto_tsquery('pg_catalog.simple'::pg_catalog.regconfig, $1)",
      );
      expect(parameters).toEqual([q]);
      expect(result.items[0]?.title).toBe(record.title);
      expect(result.items[0]).not.toHaveProperty('content');
      expect(result.items[0]).not.toHaveProperty('metadata');
      expect(f.unfiltered).not.toHaveBeenCalled();
    },
  );

  it('returns an empty paginated response for no matches', async () => {
    const f = fixture();
    f.execute.mockResolvedValue([[], 0]);
    expect(
      await f.service.findAll({ page: 1, limit: 20, q: 'inexistente' }),
    ).toEqual({
      items: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
  });

  it.each(['note', 'document', 'meeting', 'web_page'] as const)(
    'parameterizes the optional type %s',
    async (sourceType) => {
      const f = fixture();
      await f.service.findAll({
        page: 1,
        limit: 20,
        q: 'astronomia',
        sourceType,
      });
      const [sql, parameters] = f.builder.getQueryAndParameters();
      expect(sql).toContain('"source"."source_type" = $2');
      expect(parameters).toEqual(['astronomia', sourceType]);
    },
  );

  it('filters by type alone without computing a text vector', async () => {
    const f = fixture();
    await f.service.findAll({ page: 1, limit: 20, sourceType: 'document' });
    const [sql, parameters] = f.builder.getQueryAndParameters();
    expect(sql).not.toContain('to_tsvector');
    expect(parameters).toEqual(['document']);
  });

  it('retains bounded offset pagination, stable order, summary projection, and soft-delete exclusion', async () => {
    const f = fixture();
    f.execute.mockResolvedValue([[record], 23]);
    const result = await f.service.findAll({
      page: 3,
      limit: 10,
      q: 'astronomia',
    });
    const sql = f.builder.getSql();
    expect(sql).toContain('"source"."deleted_at" IS NULL');
    expect(f.builder.expressionMap.withDeleted).toBe(false);
    expect(f.builder.expressionMap.orderBys).toEqual({
      'source.createdAt': 'DESC',
      'source.id': 'DESC',
    });
    expect(sql).toContain(
      'ORDER BY "source_created_at" DESC, "source_id" DESC',
    );
    expect(sql).toContain('LIMIT 10 OFFSET 20');
    expect(sql.split(' FROM ')[0]).not.toMatch(/"content"|"metadata"/);
    expect(result.pagination).toEqual({
      page: 3,
      limit: 10,
      total: 23,
      totalPages: 3,
    });
  });

  it.each([
    "astronomia'); DROP TABLE app.knowledge_sources; --",
    "café %_\\ ' & | !",
  ])('keeps adversarial text entirely in bound parameters: %s', async (q) => {
    const f = fixture();
    await f.service.findAll({ page: 1, limit: 20, q });
    const [sql, parameters] = f.builder.getQueryAndParameters();
    expect(parameters).toEqual([q]);
    expect(sql).not.toContain(q);
    expect(sql).not.toContain('DROP TABLE');
    expect(sql).toContain('@@ pg_catalog.plainto_tsquery');
  });

  it('preserves the original repository call without any filters', async () => {
    const f = fixture();
    await f.service.findAll({ page: 1, limit: 20 });
    expect(f.createQuery).not.toHaveBeenCalled();
    expect(f.unfiltered).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 0,
        take: 20,
        order: { createdAt: 'DESC', id: 'DESC' },
      }),
    );
  });
});

describe('Knowledge search HTTP security (real Nest, synthetic repository)', () => {
  let application: INestApplication<App> | undefined;
  afterEach(async () => {
    await application?.close();
    application = undefined;
  });
  async function start() {
    const f = fixture(),
      logs: unknown[][] = [];
    const module = await Test.createTestingModule({
      imports: [ApiAuthModule.forE2e()],
      controllers: [KnowledgeController],
      providers: [
        KnowledgeService,
        {
          provide: getRepositoryToken(KnowledgeSource),
          useValue: f.repository,
        },
      ],
    }).compile();
    const logger: LoggerService = {
      log: (...args) => {
        logs.push(args);
      },
      error: (...args) => {
        logs.push(args);
      },
      warn: (...args) => {
        logs.push(args);
      },
    };
    application = module.createNestApplication<INestApplication<App>>({
      logger,
    });
    configureHttpApp(application);
    await application.init();
    return {
      ...f,
      logs,
      server: application.getHttpServer(),
      authorization: application.get<string>(E2E_API_AUTHORIZATION),
    };
  }

  it('requires Bearer before validating filters or accessing the repository', async () => {
    const f = await start();
    for (const query of [
      'q=astronomia&sourceType=note',
      'q=' + 'x'.repeat(201),
    ]) {
      await request(f.server)
        .get('/api/v1/knowledge?' + query)
        .expect(401);
      await request(f.server)
        .get('/api/v1/knowledge?' + query)
        .set('Authorization', 'Bearer invalid')
        .expect(401);
    }
    expect(f.execute).not.toHaveBeenCalled();
    expect(f.unfiltered).not.toHaveBeenCalled();
  });

  it('accepts authorized search, normalization, type and pagination without changing response fields', async () => {
    const f = await start();
    const response = await request(f.server)
      .get('/api/v1/knowledge')
      .query({ q: '  astronomia  ', sourceType: 'note', page: 2, limit: 10 })
      .set('Authorization', f.authorization)
      .expect(200);
    expect(f.builder.getParameters()).toEqual({
      q: 'astronomia',
      sourceType: 'note',
    });
    expect(response.body.items[0].title).toBe(record.title);
    expect(response.body.items[0]).not.toHaveProperty('content');
    expect(response.body.pagination).toEqual({
      page: 2,
      limit: 10,
      total: 1,
      totalPages: 1,
    });
  });

  it.each([
    'q=' + 'x'.repeat(201),
    'q=%00',
    'q=a&q=b',
    'sourceType=other',
    'sourceType=note&sourceType=document',
    'unknown=1',
  ])(
    'returns 400 for invalid query %s before repository access',
    async (query) => {
      const f = await start();
      await request(f.server)
        .get('/api/v1/knowledge?' + query)
        .set('Authorization', f.authorization)
        .expect(400);
      expect(f.execute).not.toHaveBeenCalled();
      expect(f.unfiltered).not.toHaveBeenCalled();
    },
  );

  it('does not expose search terms or credentials when the database fails', async () => {
    const f = await start(),
      q = 'SYNTHETIC_PRIVATE_SEARCH';
    f.execute.mockRejectedValue(
      new QueryFailedError(
        'SELECT synthetic',
        [q, f.authorization],
        Object.assign(new Error(q), { code: '22P02' }),
      ),
    );
    const response = await request(f.server)
      .get('/api/v1/knowledge')
      .query({ q })
      .set('Authorization', f.authorization)
      .expect(500);
    expect(response.body).toEqual({
      statusCode: 500,
      message: 'Internal server error',
    });
    const output = inspect(f.logs, { depth: 10 });
    expect(output).toContain('code=22P02');
    for (const secret of [q, f.authorization]) {
      expect(output).not.toContain(secret);
      expect(response.text).not.toContain(secret);
    }
  });
});
