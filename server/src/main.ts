import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureHttpApp } from './http-setup.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule.forRuntime());
  const configService = app.get(ConfigService);

  configureHttpApp(app);
  app.enableShutdownHooks();

  const port = configService.get<number>('PORT', 3000);

  await app.listen(port);
}

await bootstrap();
