import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { Repository } from 'typeorm';

import { AppModule } from '../src/app.module.js';
import { configureHttpApp } from '../src/http-setup.js';
import { KnowledgeSource } from '../src/knowledge/entities/knowledge-source.entity.js';

describe('Knowledge API (e2e)', () => {
  let app: INestApplication<App>;
  let repository: Repository<KnowledgeSource>;

  const createdIds: string[] = [];

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureHttpApp(app);

    await app.init();

    repository = app.get<Repository<KnowledgeSource>>(
      getRepositoryToken(KnowledgeSource),
    );
  });

  afterEach(async () => {
    for (const id of createdIds.splice(0)) {
      await repository.softDelete(id);
    }
  });

  afterAll(async () => {
    await app.close();
  });

  it('POST and GET should persist and retrieve a knowledge source', async () => {
    const payload = {
      title: 'Conhecimento criado pelo teste E2E',
      content: 'Validando a integração HTTP com PostgreSQL.',
      sourceType: 'note',
      tags: ['e2e', 'jarvis'],
      metadata: {
        origin: 'automated-test',
      },
    };

    const created = await request(app.getHttpServer())
      .post('/api/v1/knowledge')
      .send(payload)
      .expect(201);

    expect(created.body.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );

    expect(created.body.title).toBe(payload.title);
    expect(created.body.sourceType).toBe('note');

    createdIds.push(created.body.id);

    const listed = await request(app.getHttpServer())
      .get('/api/v1/knowledge?page=1&limit=100')
      .expect(200);

    const found = listed.body.items.find(
      (item: { id: string }) => item.id === created.body.id,
    );

    expect(found).toBeDefined();
    expect(found.title).toBe(payload.title);
    expect(found).not.toHaveProperty('content');

    expect(listed.body.pagination.limit).toBe(100);
  });

  it('should reject unsupported source types', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/knowledge')
      .send({
        title: 'Tipo inválido',
        content: 'Este conhecimento não deve ser cadastrado.',
        sourceType: 'audio',
      })
      .expect(400);
  });

  it('should reject pagination limits greater than 100', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/knowledge?page=1&limit=101')
      .expect(400);
  });

  it('should not list logically deleted knowledge sources', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/knowledge')
      .send({
        title: 'Conhecimento para exclusão lógica E2E',
        content: 'Registro utilizado para testar soft delete.',
        sourceType: 'note',
      })
      .expect(201);

    createdIds.push(created.body.id);

    await repository.softDelete(created.body.id);

    const listed = await request(app.getHttpServer())
      .get('/api/v1/knowledge?page=1&limit=100')
      .expect(200);

    const found = listed.body.items.some(
      (item: { id: string }) => item.id === created.body.id,
    );

    expect(found).toBe(false);
  });
});
