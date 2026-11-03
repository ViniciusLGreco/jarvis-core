import { Test, TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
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

  it('GET /:id should return an individual knowledge source', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/knowledge')
      .send({
        title: 'Consulta individual E2E',
        content: 'Conteúdo integral do conhecimento.',
        sourceType: 'document',
      })
      .expect(201);

    createdIds.push(created.body.id);

    const response = await request(app.getHttpServer())
      .get(`/api/v1/knowledge/${created.body.id}`)
      .expect(200);

    expect(response.body.id).toBe(created.body.id);
    expect(response.body.title).toBe('Consulta individual E2E');
    expect(response.body.content).toBe('Conteúdo integral do conhecimento.');
  });

  it('should return 404 when the knowledge source does not exist', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/knowledge/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
      .expect(404);
  });

  it('should reject invalid UUID parameters', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/knowledge/invalid-id')
      .expect(400);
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

  it('PATCH should partially update a knowledge source', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/knowledge')
      .send({
        title: 'Conhecimento original',
        content: 'Conteúdo que deverá permanecer.',
        sourceType: 'note',
        sourceUrl: 'https://example.com',
        metadata: {
          version: 1,
        },
      })
      .expect(201);

    createdIds.push(created.body.id);

    const updated = await request(app.getHttpServer())
      .patch(`/api/v1/knowledge/${created.body.id}`)
      .send({
        title: 'Conhecimento atualizado',
        sourceUrl: null,
        metadata: {
          version: 2,
        },
      })
      .expect(200);

    expect(updated.body.title).toBe('Conhecimento atualizado');
    expect(updated.body.content).toBe('Conteúdo que deverá permanecer.');
    expect(updated.body.sourceUrl).toBeNull();
    expect(updated.body.metadata).toEqual({
      version: 2,
    });
  });

  it('PATCH should reject an empty update', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/knowledge')
      .send({
        title: 'Teste de atualização vazia',
        content: 'Conteúdo de teste.',
        sourceType: 'note',
      })
      .expect(201);

    createdIds.push(created.body.id);

    await request(app.getHttpServer())
      .patch(`/api/v1/knowledge/${created.body.id}`)
      .send({})
      .expect(400);
  });

  it('PATCH should return 404 for a nonexistent knowledge source', async () => {
    await request(app.getHttpServer())
      .patch('/api/v1/knowledge/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
      .send({
        title: 'Novo título',
      })
      .expect(404);
  });

  it('DELETE should logically delete a knowledge source', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/knowledge')
      .send({
        title: 'Conhecimento para exclusão E2E',
        content: 'Registro utilizado para testar soft delete.',
        sourceType: 'note',
      })
      .expect(201);

    createdIds.push(created.body.id);

    await request(app.getHttpServer())
      .delete(`/api/v1/knowledge/${created.body.id}`)
      .expect(204);

    await request(app.getHttpServer())
      .get(`/api/v1/knowledge/${created.body.id}`)
      .expect(404);

    await request(app.getHttpServer())
      .patch(`/api/v1/knowledge/${created.body.id}`)
      .send({
        title: 'Tentativa de atualização',
      })
      .expect(404);

    await request(app.getHttpServer())
      .delete(`/api/v1/knowledge/${created.body.id}`)
      .expect(404);
  });

  it('DELETE should return 404 for a nonexistent knowledge source', async () => {
    await request(app.getHttpServer())
      .delete('/api/v1/knowledge/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
      .expect(404);
  });

  it('DELETE should reject invalid UUID parameters', async () => {
    await request(app.getHttpServer())
      .delete('/api/v1/knowledge/invalid-id')
      .expect(400);
  });
  it('PATCH and DELETE should remain consistent when executed concurrently', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/knowledge')
      .send({
        title: 'Teste de concorrência',
        content: 'Validando operações simultâneas.',
        sourceType: 'note',
      })
      .expect(201);

    createdIds.push(created.body.id);

    const [updated, deleted] = await Promise.all([
      request(app.getHttpServer())
        .patch(`/api/v1/knowledge/${created.body.id}`)
        .send({
          title: 'Atualização concorrente',
        })
        .ok(() => true),

      request(app.getHttpServer())
        .delete(`/api/v1/knowledge/${created.body.id}`)
        .ok(() => true),
    ]);

    expect(deleted.status).toBe(204);
    expect([200, 404]).toContain(updated.status);

    await request(app.getHttpServer())
      .get(`/api/v1/knowledge/${created.body.id}`)
      .expect(404);
  });
});
