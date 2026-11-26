import { z } from 'zod';

import { KNOWLEDGE_SOURCE_TYPES } from './entities/knowledge-source.entity.js';

const titleSchema = z
  .string()
  .trim()
  .min(1, 'O título é obrigatório.')
  .max(200, 'O título deve ter no máximo 200 caracteres.');

const contentSchema = z
  .string()
  .min(1, 'O conteúdo é obrigatório.')
  .refine(
    (value) => value.trim().length > 0,
    'O conteúdo não pode estar vazio.',
  );

const sourceUrlSchema = z.url({
  protocol: /^https?$/,
});

const tagsSchema = z
  .array(z.string().trim().min(1, 'A etiqueta não pode estar vazia.'))
  .max(20, 'São permitidas no máximo 20 etiquetas.');

const metadataSchema = z.record(z.string(), z.unknown());

export const createKnowledgeSourceSchema = z.strictObject({
  title: titleSchema,
  content: contentSchema,
  sourceType: z.enum(KNOWLEDGE_SOURCE_TYPES),
  sourceUrl: sourceUrlSchema.optional(),
  tags: tagsSchema.default([]),
  metadata: metadataSchema.default({}),
});

export type CreateKnowledgeSourceInput = z.infer<
  typeof createKnowledgeSourceSchema
>;

export const updateKnowledgeSourceSchema = z
  .strictObject({
    title: titleSchema.optional(),
    content: contentSchema.optional(),
    sourceType: z.enum(KNOWLEDGE_SOURCE_TYPES).optional(),
    sourceUrl: sourceUrlSchema.nullable().optional(),
    tags: tagsSchema.optional(),
    metadata: metadataSchema.optional(),
  })
  .refine(
    (value) => Object.keys(value).length > 0,
    'Informe pelo menos um campo para atualização.',
  );

export type UpdateKnowledgeSourceInput = z.infer<
  typeof updateKnowledgeSourceSchema
>;

export const knowledgeSourceIdSchema = z.uuid();

export type KnowledgeSourceId = z.infer<typeof knowledgeSourceIdSchema>;

export const listKnowledgeSourcesQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z
    .string()
    .max(200)
    .refine(
      (value) =>
        !Array.from(value).some(
          (character) =>
            character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
        ),
      'A busca não aceita caracteres de controle.',
    )
    .trim()
    .transform((value) => value || undefined)
    .optional(),
  sourceType: z.enum(KNOWLEDGE_SOURCE_TYPES).optional(),
});

export type ListKnowledgeSourcesQuery = z.infer<
  typeof listKnowledgeSourcesQuerySchema
>;
