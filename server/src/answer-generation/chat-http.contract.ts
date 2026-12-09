import { z } from 'zod';
import {
  ragAnswerReferencesSchema,
  llmResultSchema,
  questionSchema,
} from './llm-contract.js';
import {
  extractiveAnswerSchema,
  abstainedAnswerSchema,
} from './extractive-answer.js';

export const chatQuestionSchema = z.strictObject({
  question: questionSchema,
  mode: z.literal('extractive').optional(),
});
const answer = {
  text: llmResultSchema.shape.text,
  usage: llmResultSchema.shape.usage,
  references: ragAnswerReferencesSchema,
};

/** Public projection only; never return provider identity or configuration. */
export const chatAnswerSchema = z.discriminatedUnion('status', [
  extractiveAnswerSchema,
  abstainedAnswerSchema,
  z.strictObject({
    status: z.literal('no_evidence'),
    references: ragAnswerReferencesSchema,
  }),
  z.strictObject({
    ...answer,
    status: z.literal('generated'),
    completion: z.literal('completed'),
  }),
  z.strictObject({
    ...answer,
    status: z.literal('incomplete'),
    completion: z.literal('output_limit'),
  }),
  z.strictObject({
    ...answer,
    status: z.literal('refused'),
    completion: z.literal('refused'),
  }),
]);
