import { z } from 'zod';

export const environmentSchema = z.looseObject({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),

  PORT: z.coerce
    .number()
    .int()
    .min(1)
    .max(65535)
    .default(3000),
});

export type EnvironmentVariables = z.infer<
  typeof environmentSchema
>;
