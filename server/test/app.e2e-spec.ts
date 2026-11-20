import request from 'supertest';
import {
  createProtectedTestApplication,
  closeProtectedTestApplication,
} from './support/application.js';

describe('Health API (e2e)', () => {
  let worker:
    Awaited<ReturnType<typeof createProtectedTestApplication>> | undefined;

  beforeAll(async () => {
    worker = await createProtectedTestApplication();
  }, 55000);

  it('GET /api/v1/health should return 200 and status ok', async () => {
    await request(worker!.application.getHttpServer())
      .get('/api/v1/health')
      .timeout({ response: 5000, deadline: 5000 })
      .expect(200)
      .expect({ status: 'ok' });
  });

  it('should not expose the health route without the version prefix', async () => {
    await request(worker!.application.getHttpServer())
      .get('/health')
      .timeout({ response: 5000, deadline: 5000 })
      .expect(404);
  });

  afterAll(async () => {
    await closeProtectedTestApplication(worker);
  }, 30000);
});
