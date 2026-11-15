import { resolve } from 'node:path';
import { createMigrationOptions } from './migration-options.js';

// Somente fábrica pura: não importa datasource, AppModule nem cria conexão.
describe('createMigrationOptions', () => {
  const connection = Object.freeze({
    host: '127.0.0.1',
    port: 55432,
    database: 'isolated',
    username: 'jarvis_migrator',
    password: 'synthetic-unit-value',
  });

  it('preserves the CLI contract and security settings', () => {
    const directory = resolve('isolated-build');
    expect(createMigrationOptions(connection, directory)).toEqual({
      type: 'postgres',
      ...connection,
      schema: 'app',
      entities: [],
      migrations: [resolve(directory, 'database/migrations/*.js')],
      migrationsTableName: 'typeorm_migrations',
      synchronize: false,
      migrationsRun: false,
      logging: false,
      extra: {
        application_name: 'jarvis-migrator',
        connectionTimeoutMillis: 5000,
        idleTimeoutMillis: 30000,
      },
    });
  });

  it('uses only the supplied connection and build directory', () => {
    const explicit = { ...connection, host: 'explicit.invalid', port: 55439 };
    const result = createMigrationOptions(explicit, resolve('another-build'));
    expect(result.host).toBe(explicit.host);
    expect(result.port).toBe(explicit.port);
    expect(result.password).toBe(connection.password);
    expect(result.migrations).toEqual([
      resolve('another-build', 'database/migrations/*.js'),
    ]);
  });

  it('returns independent mutable option containers without mutating input', () => {
    const first = createMigrationOptions(connection, resolve('dist'));
    const second = createMigrationOptions(connection, resolve('dist'));
    expect(first).not.toBe(second);
    expect(first.extra).not.toBe(second.extra);
    expect(first.entities).not.toBe(second.entities);
    expect(first.migrations).not.toBe(second.migrations);
    expect(connection.port).toBe(55432);
  });
});
