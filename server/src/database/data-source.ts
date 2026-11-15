import 'reflect-metadata';

import { readFile } from 'node:fs/promises';
import { loadEnvFile } from 'node:process';
import { isAbsolute, resolve } from 'node:path';

import { z } from 'zod';
import { DataSource } from 'typeorm';
import { createMigrationOptions } from './migration-options.js';

const migrationEnvironmentSchema = z.object({
  DATABASE_HOST: z.string().trim().min(1),

  DATABASE_PORT: z.coerce.number().int().min(1).max(65535),

  DATABASE_NAME: z.string().trim().min(1),

  MIGRATOR_DATABASE_USER: z.literal('jarvis_migrator'),

  MIGRATOR_DATABASE_PASSWORD_FILE: z.string().trim().min(1),
});

loadEnvFile(resolve(process.cwd(), '.env.migrations'));

const environment = migrationEnvironmentSchema.parse(process.env);

const passwordPath = isAbsolute(environment.MIGRATOR_DATABASE_PASSWORD_FILE)
  ? environment.MIGRATOR_DATABASE_PASSWORD_FILE
  : resolve(process.cwd(), environment.MIGRATOR_DATABASE_PASSWORD_FILE);

const password = (await readFile(passwordPath, 'utf8')).trim();

if (!password) {
  throw new Error('The migration database password file is empty.');
}

const dataSource = new DataSource(
  createMigrationOptions(
    {
      host: environment.DATABASE_HOST,
      port: environment.DATABASE_PORT,

      username: environment.MIGRATOR_DATABASE_USER,
      password,

      database: environment.DATABASE_NAME,
    },
    resolve(process.cwd(), 'dist'),
  ),
);

export default dataSource;
