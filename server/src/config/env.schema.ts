import { z } from 'zod';

export const environmentSchema = z.looseObject({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),

  PORT: z.coerce.number().int().min(1).max(65535).default(3000),

  API_AUTH_TOKEN_FILE: z
    .string()
    .trim()
    .min(1)
    .regex(/^[^\0\r\n]+$/),

  DATABASE_HOST: z.string().trim().min(1),

  DATABASE_PORT: z.coerce.number().int().min(1).max(65535),

  DATABASE_NAME: z.string().trim().min(1),

  DATABASE_USER: z.string().trim().min(1),

  DATABASE_PASSWORD_FILE: z.string().trim().min(1),
});

export type EnvironmentVariables = z.infer<typeof environmentSchema>;
