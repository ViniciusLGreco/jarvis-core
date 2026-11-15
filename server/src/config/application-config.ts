import type { ConfigModuleOptions } from '@nestjs/config';
import { isAbsolute, join, normalize, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { z } from 'zod';

import { environmentSchema } from './env.schema.js';

const pathSchema = z.string().min(1).refine(
  (value) => isAbsolute(value) && !/[\0\r\n]/.test(value) &&
    !value.split(/[\\/]/).some((part) => part === '.' || part === '..'),
);

function samePath(left: string, right: string): boolean {
  const canonical = (value: string) => {
    const result = normalize(value);
    return process.platform === 'win32' ? result.toLowerCase() : result;
  };
  return canonical(left) === canonical(right);
}

export const e2eApplicationConfigSchema = z.strictObject({
  schemaVersion: z.literal(1),
  mode: z.literal('e2e'),
  runId: z.string().regex(/^[a-f0-9]{32}$/),
  privateDirectory: pathSchema,
  nodeEnv: z.literal('test'),
  database: z.strictObject({
    host: z.literal('127.0.0.1'),
    port: z.number().int().min(1024).max(65535).refine((port) => port !== 5432),
    database: z.literal('jarvis_core'),
    username: z.literal('jarvis_app'),
    passwordFile: pathSchema,
  }),
  applicationName: z.string().regex(/^je2e-[a-f0-9]{8}-[a-f0-9]{32}$/),
}).superRefine((config, context) => {
  const directory = resolve(tmpdir(), `jarvis-e2e-${config.runId}`);
  if (!samePath(config.privateDirectory, directory) ||
      !samePath(config.database.passwordFile, join(directory, 'app.secret')) ||
      !config.applicationName.startsWith(`je2e-${config.runId.slice(0, 8)}-`)) {
    context.addIssue({ code: 'custom', message: 'Invalid E2E binding.' });
  }
});

export type E2eApplicationConfig = z.infer<typeof e2eApplicationConfigSchema>;

export function parseE2eApplicationConfig(input: unknown): E2eApplicationConfig {
  const result = e2eApplicationConfigSchema.safeParse(input);
  if (!result.success) throw new Error('E2E_CONFIGURATION_INVALID');
  return result.data;
}

declare const attestedBootstrap: unique symbol;
export interface E2eBootstrapAuthorization {
  readonly [attestedBootstrap]: true;
}

/** Closed until real attestation exists in 3.11.4. There is no permit issuer,
 * environment bypass, callback or test override in this increment. */
export function assertE2eBootstrapAuthorization(
  _authorization: unknown,
): asserts _authorization is E2eBootstrapAuthorization {
  throw new Error('E2E_BOOTSTRAP_NOT_ATTESTED: orchestrator is not operational.');
}

/** Options only: this function does not load an environment file. */
export function createRuntimeConfigOptions(): ConfigModuleOptions {
  return {
    isGlobal: true,
    envFilePath: '.env',
    validate: (config) => environmentSchema.parse(config),
  };
}

/** Pure mapping; configuration validity is not bootstrap authorization. */
export function createE2eConfigOptions(input: unknown): ConfigModuleOptions {
  const config = parseE2eApplicationConfig(input);
  return {
    isGlobal: true,
    ignoreEnvFile: true,
    validatePredefined: false,
    skipProcessEnv: true,
    validate: () => ({
      NODE_ENV: config.nodeEnv,
      PORT: 3000,
      DATABASE_HOST: config.database.host,
      DATABASE_PORT: config.database.port,
      DATABASE_NAME: config.database.database,
      DATABASE_USER: config.database.username,
      DATABASE_PASSWORD_FILE: config.database.passwordFile,
    }),
  };
}
