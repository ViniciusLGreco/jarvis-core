import { z } from 'zod';

import { isAbsolute } from 'node:path';

export const environmentSchema = z.looseObject({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),

  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  CHAT_OLLAMA_MODEL: z
    .string()
    .max(110)
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*:[a-zA-Z0-9][a-zA-Z0-9._-]*$/)
    .refine((value) => !/:(cloud|local)$/i.test(value))
    .optional(),
  KNOWLEDGE_E5_MODEL_DIRECTORY: z
    .string()
    .min(1)
    .max(4_096)
    .refine((value) => isAbsolute(value) && !/[\0\r\n]/.test(value))
    .optional(),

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
