import { Module, type DynamicModule } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { readFile } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';

import {
  assertE2eBootstrapAuthorization,
  consumeE2eDatasourceAuthorization,
  parseE2eApplicationConfig,
} from '../config/application-config.js';
import {
  createE2eDatabaseOptions,
  createRuntimeDatabaseOptions,
} from './database-options.js';
import { initializeRuntimeDataSource } from './database-diagnostics.js';

@Module({})
export class DatabaseModule {
  static forRuntime(): DynamicModule {
    return {
      module: DatabaseModule,
      imports: [TypeOrmModule.forRootAsync({
        inject: [ConfigService],
        dataSourceFactory: initializeRuntimeDataSource,
        useFactory: async (configService: ConfigService) => {
          const passwordFile = configService.getOrThrow<string>('DATABASE_PASSWORD_FILE');
          const passwordPath = isAbsolute(passwordFile)
            ? passwordFile
            : resolve(process.cwd(), passwordFile);
          const password = (await readFile(passwordPath, 'utf8')).trim();
          if (!password) throw new Error('The database password file is empty.');
          return createRuntimeDatabaseOptions({
            host: configService.getOrThrow<string>('DATABASE_HOST'),
            port: configService.getOrThrow<number>('DATABASE_PORT'),
            username: configService.getOrThrow<string>('DATABASE_USER'),
            database: configService.getOrThrow<string>('DATABASE_NAME'),
            nodeEnv: configService.get<string>('NODE_ENV'),
          }, password);
        },
      })],
      exports: [TypeOrmModule],
    };
  }

  static forE2e(input: unknown, authorization?: unknown): DynamicModule {
    const config = parseE2eApplicationConfig(input);
    assertE2eBootstrapAuthorization(authorization, config);
    return {
      module: DatabaseModule,
      imports: [TypeOrmModule.forRootAsync({
        useFactory: async () => {
          const lease = consumeE2eDatasourceAuthorization(authorization, config);
          try {
            await lease.check(); // Parent identity, paths and migration history.
            const password = await readFile(config.database.passwordFile, 'utf8');
            if (!/^[A-Za-z0-9_-]{64}$/.test(password)) throw new Error('E2E_PASSWORD_INVALID');
            lease.assert();
            const pg = await import(new URL('../../node_modules/pg/lib/index.js', import.meta.url).href);
            return { ...createE2eDatabaseOptions(config, password), driver: lease.driver(pg.default), retryAttempts: 1, retryDelay: 0 };
          } catch {
            await lease.close().catch(() => {});
            throw new Error('E2E_DATASOURCE_PREPARATION_FAILED');
          }
        },
      })],
      exports: [TypeOrmModule],
    };
  }
}
