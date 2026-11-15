import { resolve } from 'node:path';
import type { DataSourceOptions } from 'typeorm';

export interface MigrationConnection {
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
}

/** Sem I/O, ambiente ou conexão. O chamador fornece também a raiz do build. */
export function createMigrationOptions(
  connection: MigrationConnection,
  buildDirectory: string,
): Extract<DataSourceOptions, { type: 'postgres' }> {
  return {
    type: 'postgres',
    host: connection.host,
    port: connection.port,
    username: connection.username,
    password: connection.password,
    database: connection.database,
    schema: 'app',
    entities: [],
    migrations: [resolve(buildDirectory, 'database/migrations/*.js')],
    migrationsTableName: 'typeorm_migrations',
    synchronize: false,
    migrationsRun: false,
    logging: false,
    extra: {
      application_name: 'jarvis-migrator',
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
    },
  };
}
