import {
  StandardSchemaValidationPipe,
  type INestApplication,
} from '@nestjs/common';

export function configureHttpApp(app: INestApplication): void {
  app.setGlobalPrefix('api/v1');

  app.useGlobalPipes(new StandardSchemaValidationPipe());
}
