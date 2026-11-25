import type { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { parseE2eApplicationConfig } from '../config/application-config.js';
import { SafeTypeOrmLogger } from './database-diagnostics.js';

export interface RuntimeDatabaseConfig {
  host: string;
  port: number;
  username: string;
  database: string;
  nodeEnv: string | undefined;
}

/** Receives an already loaded password; no file reads or connections. */
export function createRuntimeDatabaseOptions(
  config: RuntimeDatabaseConfig,
  password: string,
): TypeOrmModuleOptions {
  const logging: ('error' | 'warn')[] = config.nodeEnv === 'development' ? ['error', 'warn'] : ['error'];
  return {
    type: 'postgres',
    host: config.host,
    port: config.port,
    username: config.username,
    password,
    database: config.database,
    schema: 'app',
    uuidExtension: 'pgcrypto',
    installExtensions: false,
    autoLoadEntities: true,
    synchronize: false,
    migrationsRun: false,
    retryAttempts: 5,
    retryDelay: 3000,
    poolSize: 10,
    extra: {
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
    },
    logging,
    logger: new SafeTypeOrmLogger(logging),
  };
}

/** Pure options, never a permit to initialize a datasource. */
export function createE2eDatabaseOptions(
  input: unknown,
  password: string,
): TypeOrmModuleOptions {
  const config = parseE2eApplicationConfig(input);
  const options = createRuntimeDatabaseOptions({
    host: config.database.host,
    port: config.database.port,
    username: config.database.username,
    database: config.database.database,
    nodeEnv: config.nodeEnv,
  }, password);
  return {
    ...options,
    logging: false,
    logger: new SafeTypeOrmLogger(false),
    extra: { ...options.extra, application_name: config.applicationName,
      options: '-c search_path=app,public', replication: 'false', ssl: false, sslnegotiation: 'postgres', client_encoding: 'UTF8',
      statement_timeout: 15000, query_timeout: 15000 },
  };
}
