import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';

import { E2E_API_AUTHORIZATION } from '../src/auth/api-auth.module.js';
import { KnowledgeSource } from '../src/knowledge/entities/knowledge-source.entity.js';
import {
  createProtectedTestApplication,
  closeProtectedTestApplication,
} from './support/application.js';
import { KnowledgeFixtures } from './support/fixtures.js';
import {
  createKnowledgeEvidence,
  type KnowledgeEvidence,
} from './support/functional-evidence.js';

// Case budgets sum their individual HTTP limits plus 1 s for local work.
// Parallel requests share a round. HTTP, cleanup and worker deadlines stay separate.
describe('Knowledge API (e2e)', () => {
  let app: INestApplication<App>;
  let apiAuthorization: string;
  let worker:
    Awaited<ReturnType<typeof createProtectedTestApplication>> | undefined;
  let fixtures: KnowledgeFixtures<request.Response> | undefined;
  let evidence: KnowledgeEvidence | undefined;

  beforeAll(async () => {
    worker = await createProtectedTestApplication();
    app = worker.application;
    apiAuthorization = app.get<string>(E2E_API_AUTHORIZATION);
    evidence = await createKnowledgeEvidence(worker.config);
    const source = app.get(DataSource);
    evidence.attach(app.getHttpServer() as Server, source);
    const repository = source.getRepository(KnowledgeSource);
    fixtures = evidence.wrap(
      new KnowledgeFixtures(worker.config.runId, {
        post: async (payload) =>
          evidence!.perform(
            'post',
            'create',
            evidence!.ordinal === 5 ? 400 : 201,
            async () =>
              request(app.getHttpServer())
                .post('/api/v1/knowledge')
                .set('Authorization', apiAuthorization)
                .send(payload)
                .ok(() => true)
                .timeout({ response: 5000, deadline: 5000 }),
          ),
        get: async (id) =>
          evidence!.perform('get', 'request', 404, async () =>
            request(app.getHttpServer())
              .get(`/api/v1/knowledge/${id}`)
              .set('Authorization', apiAuthorization)
              .timeout({ response: 5000, deadline: 5000 })
              .ok(() => true)
              .timeout({ response: 5000, deadline: 5000 }),
          ),
        list: async (page, limit) =>
          evidence!.perform('list', 'request', 200, async () =>
            request(app.getHttpServer())
              .get(`/api/v1/knowledge?page=${page}&limit=${limit}`)
              .set('Authorization', apiAuthorization)
              .timeout({ response: 5000, deadline: 5000 })
              .ok(() => true)
              .timeout({ response: 5000, deadline: 5000 }),
          ),
        softDelete: async (id) =>
          evidence!.perform('cleanup', 'cleanup', null, async () =>
            repository.softDelete(id),
          ),
      }),
    );
  }, 55000);

  beforeEach(({ task }) => {
    const cases =
      task.suite?.tasks.filter((item) => item.type === 'test') ?? [];
    evidence?.start(cases.indexOf(task) + 1);
  });

  afterEach(async ({ task }) => {
    evidence?.caseFailure(task.result?.errors);
    await fixtures?.cleanup();
  });

  afterAll(async () => {
    let failed = false,
      primary: unknown;
    try {
      await closeProtectedTestApplication(worker, fixtures);
    } catch (error) {
      failed = true;
      primary = error;
    } finally {
      try {
        evidence?.close();
      } catch (error) {
        if (!failed) {
          failed = true;
          primary = error;
        }
      }
    }
    if (failed) throw primary;
  }, 30000);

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

    const created = await fixtures!.create(payload);

    await evidence!.perform('assertion', 'assertion', null, async () => {
      expect(created.body.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );

      expect(created.body.title).toBe(payload.title);
    });

    const { response: listed, item: found } = await fixtures!.listed(
      created.body.id,
    );

    await evidence!.perform('assertion', 'assertion', null, async () => {
      expect(found).toBeDefined();
      expect(found.title).toBe(payload.title);
      expect(found).not.toHaveProperty('content');
      expect(listed.body.pagination.limit).toBe(100);
    });
  }, 11_000);

  it('GET /:id should return an individual knowledge source', async () => {
    const created = await fixtures!.create({
      title: 'Consulta individual E2E',
      content: 'Conteúdo integral do conhecimento.',
      sourceType: 'document',
    });

    const response = await request(app.getHttpServer())
      .get(`/api/v1/knowledge/${created.body.id}`)
      .set('Authorization', apiAuthorization)
      .timeout({ response: 5000, deadline: 5000 })
      .expect(200);

    expect(response.body.id).toBe(created.body.id);
    expect(response.body.title).toBe('Consulta individual E2E');
    expect(response.body.content).toBe('Conteúdo integral do conhecimento.');
  }, 11_000);

  it('should return 404 when the knowledge source does not exist', async () => {
    const id = await fixtures!.missingId();
    await evidence!.perform('get', 'request', 404, async () =>
      request(app.getHttpServer())
        .get(`/api/v1/knowledge/${id}`)
        .set('Authorization', apiAuthorization)
        .timeout({ response: 5000, deadline: 5000 })
        .expect(404),
    );
  }, 11_000);

  it('should reject invalid UUID parameters', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/knowledge/invalid-id')
      .set('Authorization', apiAuthorization)
      .timeout({ response: 5000, deadline: 5000 })
      .expect(400);
  });

  it('should reject unsupported source types', async () => {
    const response = await fixtures!.post({
      title: 'Tipo inválido',
      content: 'Este conhecimento não deve ser cadastrado.',
      sourceType: 'audio',
    });
    expect(response.status).toBe(400);
  });

  it('should reject pagination limits greater than 100', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/knowledge?page=1&limit=101')
      .set('Authorization', apiAuthorization)
      .timeout({ response: 5000, deadline: 5000 })
      .expect(400);
  });

  it('PATCH should partially update a knowledge source', async () => {
    const created = await fixtures!.create({
      title: 'Conhecimento original',
      content: 'Conteúdo que deverá permanecer.',
      sourceType: 'note',
      sourceUrl: 'https://example.com',
      metadata: {
        version: 1,
      },
    });

    const updated = await request(app.getHttpServer())
      .patch(`/api/v1/knowledge/${created.body.id}`)
      .set('Authorization', apiAuthorization)
      .timeout({ response: 8000, deadline: 8000 })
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
  }, 14_000);

  it('PATCH should reject an empty update', async () => {
    const created = await fixtures!.create({
      title: 'Teste de atualização vazia',
      content: 'Conteúdo de teste.',
      sourceType: 'note',
    });

    await request(app.getHttpServer())
      .patch(`/api/v1/knowledge/${created.body.id}`)
      .set('Authorization', apiAuthorization)
      .timeout({ response: 5000, deadline: 5000 })
      .send({})
      .expect(400);
  }, 11_000);

  it('PATCH should return 404 for a nonexistent knowledge source', async () => {
    const id = await fixtures!.missingId();
    await evidence!.perform('patch', 'request', 404, async () =>
      request(app.getHttpServer())
        .patch(`/api/v1/knowledge/${id}`)
        .set('Authorization', apiAuthorization)
        .timeout({ response: 5000, deadline: 5000 })
        .send({
          title: 'Novo título',
        })
        .expect(404),
    );
  }, 11_000);

  it('DELETE should logically delete a knowledge source', async () => {
    const created = await fixtures!.create({
      title: 'Conhecimento para exclusão E2E',
      content: 'Registro utilizado para testar soft delete.',
      sourceType: 'note',
    });

    await request(app.getHttpServer())
      .delete(`/api/v1/knowledge/${created.body.id}`)
      .set('Authorization', apiAuthorization)
      .timeout({ response: 5000, deadline: 5000 })
      .expect(204);

    await request(app.getHttpServer())
      .get(`/api/v1/knowledge/${created.body.id}`)
      .set('Authorization', apiAuthorization)
      .timeout({ response: 5000, deadline: 5000 })
      .expect(404);

    await request(app.getHttpServer())
      .patch(`/api/v1/knowledge/${created.body.id}`)
      .set('Authorization', apiAuthorization)
      .timeout({ response: 5000, deadline: 5000 })
      .send({
        title: 'Tentativa de atualização',
      })
      .expect(404);

    await request(app.getHttpServer())
      .delete(`/api/v1/knowledge/${created.body.id}`)
      .set('Authorization', apiAuthorization)
      .timeout({ response: 5000, deadline: 5000 })
      .expect(404);
  }, 26_000);

  it('DELETE should return 404 for a nonexistent knowledge source', async () => {
    const id = await fixtures!.missingId();
    await evidence!.perform('delete', 'request', 404, async () =>
      request(app.getHttpServer())
        .delete(`/api/v1/knowledge/${id}`)
        .set('Authorization', apiAuthorization)
        .timeout({ response: 5000, deadline: 5000 })
        .expect(404),
    );
  }, 11_000);

  it('DELETE should reject invalid UUID parameters', async () => {
    await request(app.getHttpServer())
      .delete('/api/v1/knowledge/invalid-id')
      .set('Authorization', apiAuthorization)
      .timeout({ response: 5000, deadline: 5000 })
      .expect(400);
  });
  it('PATCH and DELETE should remain consistent when executed concurrently', async () => {
    const created = await fixtures!.create({
      title: 'Teste de concorrência',
      content: 'Validando operações simultâneas.',
      sourceType: 'note',
    });

    const [updated, deleted] = await Promise.all([
      request(app.getHttpServer())
        .patch(`/api/v1/knowledge/${created.body.id}`)
        .set('Authorization', apiAuthorization)
        .timeout({ response: 10000, deadline: 10000 })
        .send({
          title: 'Atualização concorrente',
        })
        .ok(() => true),

      request(app.getHttpServer())
        .delete(`/api/v1/knowledge/${created.body.id}`)
        .set('Authorization', apiAuthorization)
        .timeout({ response: 10000, deadline: 10000 })
        .ok(() => true),
    ]);

    expect(deleted.status).toBe(204);
    expect([200, 404]).toContain(updated.status);

    await request(app.getHttpServer())
      .get(`/api/v1/knowledge/${created.body.id}`)
      .set('Authorization', apiAuthorization)
      .timeout({ response: 5000, deadline: 5000 })
      .expect(404);
  }, 21_000);
});
