import { z } from 'zod';

import { KNOWLEDGE_SOURCE_TYPES } from './entities/knowledge-source.entity.js';

export const createKnowledgeSourceSchema = z.strictObject({
  title: z
    .string()
    .trim()
    .min(1, 'O título é obrigatório.')
    .max(200, 'O título deve ter no máximo 200 caracteres.'),

  content: z
    .string()
    .min(1, 'O conteúdo é obrigatório.')
    .refine(
      (value) => value.trim().length > 0,
      'O conteúdo não pode estar vazio.',
    ),

  sourceType: z.enum(KNOWLEDGE_SOURCE_TYPES),

  sourceUrl: z.url({ protocol: /^https?$/ }).optional(),

  tags: z
    .array(z.string().trim().min(1, 'A etiqueta não pode estar vazia.'))
    .max(20, 'São permitidas no máximo 20 etiquetas.')
    .default([]),

  metadata: z.record(z.string(), z.unknown()).default({}),
});

export type CreateKnowledgeSourceInput = z.infer<
  typeof createKnowledgeSourceSchema
>;

export const listKnowledgeSourcesQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),

  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListKnowledgeSourcesQuery = z.infer<
  typeof listKnowledgeSourcesQuerySchema
>;
