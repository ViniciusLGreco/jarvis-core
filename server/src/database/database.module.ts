import { Module, type DynamicModule } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { readFile } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';

import {
  assertE2eBootstrapAuthorization,
  parseE2eApplicationConfig,
} from '../config/application-config.js';
import {
  createE2eDatabaseOptions,
  createRuntimeDatabaseOptions,
} from './database-options.js';

@Module({})
export class DatabaseModule {
  static forRuntime(): DynamicModule {
    return {
      module: DatabaseModule,
      imports: [TypeOrmModule.forRootAsync({
        inject: [ConfigService],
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
    assertE2eBootstrapAuthorization(authorization);
    return {
      module: DatabaseModule,
      imports: [TypeOrmModule.forRootAsync({
        useFactory: async () => {
          // Real path/ACL/session attestation belongs to 3.11.4. Recheck before
          // credential I/O; no authorization can currently satisfy this gate.
          assertE2eBootstrapAuthorization(authorization);
          const password = (await readFile(config.database.passwordFile, 'utf8')).trim();
          if (!password) throw new Error('E2E_PASSWORD_INVALID');
          return createE2eDatabaseOptions(config, password);
        },
      })],
      exports: [TypeOrmModule],
    };
  }
}
