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

export async function listenHttpApp(
  app: INestApplication,
  port: number,
  nodeEnv: string | undefined,
): Promise<void> {
  if (nodeEnv === 'development') await app.listen(port, '127.0.0.1');
  else await app.listen(port);
}
