import {
  StandardSchemaValidationPipe,
  type INestApplication,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { DatabaseExceptionFilter } from './database/database-exception.filter.js';

export function configureHttpApp(app: INestApplication): void {
  app.setGlobalPrefix('api/v1');

  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.useGlobalFilters(
    new DatabaseExceptionFilter(app.get(HttpAdapterHost).httpAdapter),
  );
}
