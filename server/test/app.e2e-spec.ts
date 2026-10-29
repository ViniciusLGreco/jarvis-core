import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureHttpApp } from './../src/http-setup.js';

describe('Health API (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureHttpApp(app);

    await app.init();
  });

  it('GET /api/v1/health should return 200 and status ok', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200)
      .expect({ status: 'ok' });
  });

  it('should not expose the health route without the version prefix', async () => {
    await request(app.getHttpServer())
      .get('/health')
      .expect(404);
  });

  afterEach(async () => {
    await app.close();
  });
});