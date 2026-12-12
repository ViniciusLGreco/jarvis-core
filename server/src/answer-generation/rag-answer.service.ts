import type { OnModuleDestroy } from '@nestjs/common';
import { z } from 'zod';
import { KNOWLEDGE_SOURCE_TYPES } from '../knowledge/entities/knowledge-source.entity.js';
import {
  KnowledgeRetrievalError,
  type KnowledgeRetrievalService,
} from '../knowledge/knowledge-retrieval.service.js';
import {
  answerReferencesSchema,
  GenerationError,
  generationSettingsSchema,
  questionSchema,
  ragAnswerReferencesSchema,
  type RagAnswerReferences,
  type ProductionLlmResult,
} from './llm-contract.js';
import { LlmClient } from './llm-client.js';
import { OllamaLlmProvider } from './ollama-llm.provider.js';
import { prepareRagContext } from './rag-context.js';
import {
  selectExtractiveEvidence,
  requiresStrictExtraction,
  type ExtractiveAnswer,
  type AbstainedAnswer,
} from './extractive-answer.js';
import {
  selectSemanticEvidence,
  type SemanticEvidence,
} from './semantic-evidence.js';

const configSchema = z.strictObject({
  ollama: z.unknown().optional(),
  maxContextBytes: z.int().min(256).max(65_536),
  minSimilarity: z.number().finite().min(-1).max(1),
});
const optionsSchema = z.strictObject({
  mode: z.enum(['extractive', 'semantic']).optional(),
  limit: z.int().min(1).max(20).default(10),
  sourceType: z.enum(KNOWLEDGE_SOURCE_TYPES).optional(),
  timeoutMs: z.int().min(1).max(60_000).default(10_000),
  signal: z.instanceof(AbortSignal).optional(),
  settings: generationSettingsSchema.default({
    temperature: 0,
    maxOutputTokens: 256,
  }),
});

const errorCodeSchema = z.enum([
  'INVALID_QUESTION',
  'INVALID_OPTIONS',
  'INVALID_CONFIGURATION',
  'UNAVAILABLE',
  'RETRIEVAL_FAILED',
  'LLM_FAILED',
  'VERIFICATION_FAILED',
  'TIMEOUT',
  'ABORTED',
  'BUSY',
  'CLOSED',
  'DRAIN_FAILED',
]);
export type RagAnswerErrorCode = z.infer<typeof errorCodeSchema>;

/** No cause, input, SQL, model response or native exception retained. */
export class RagAnswerError extends Error {
  constructor(readonly code: RagAnswerErrorCode) {
    super(`RAG answer failed: ${code}.`);
    this.name = 'RagAnswerError';
  }
}

export type LegacyRagAnswerResult =
  | { status: 'no_evidence'; references: RagAnswerReferences }
  | (ProductionLlmResult & {
      status: 'generated' | 'incomplete' | 'refused';
      references: RagAnswerReferences;
    });
export type RagAnswerResult =
  LegacyRagAnswerResult | ExtractiveAnswer | SemanticEvidence | AbstainedAnswer;

type Retrieval = Pick<
  KnowledgeRetrievalService,
  'search' | 'checkReferences' | 'whenIdle'
>;
// One RAG operation per shared retriever, including across explicit compositions.
const admitted = new WeakSet<Retrieval>();

/** Explicit internal composition only: no Nest registration, model load or I/O. */
export class RagAnswerService implements OnModuleDestroy {
  private readonly config: z.infer<typeof configSchema>;
  private readonly llm?: LlmClient;
  private active?: Promise<unknown>;
  private cancelActive?: () => void;
  private closing?: Promise<void>;
  private drainFailure?: RagAnswerError;
  private closed = false;

  constructor(
    private readonly retrieval: Retrieval,
    config: unknown,
  ) {
    const parsed = configSchema.safeParse(config);
    if (
      !parsed.success ||
      typeof retrieval?.search !== 'function' ||
      typeof retrieval?.checkReferences !== 'function' ||
      typeof retrieval?.whenIdle !== 'function'
    )
      throw new RagAnswerError('INVALID_CONFIGURATION');
    this.config = parsed.data;
    try {
      if (this.config.ollama !== undefined)
        this.llm = new LlmClient(new OllamaLlmProvider(this.config.ollama));
    } catch {
      throw new RagAnswerError('INVALID_CONFIGURATION');
    }
  }

  answer(
    question: unknown,
    options?: Omit<z.input<typeof optionsSchema>, 'mode'> & {
      mode?: undefined;
    },
  ): Promise<LegacyRagAnswerResult>;
  answer(
    question: unknown,
    options: Omit<z.input<typeof optionsSchema>, 'mode'> & {
      mode: 'extractive';
    },
  ): Promise<ExtractiveAnswer | AbstainedAnswer>;
  answer(
    question: unknown,
    options: Omit<z.input<typeof optionsSchema>, 'mode'> & { mode: 'semantic' },
  ): Promise<SemanticEvidence | ExtractiveAnswer | AbstainedAnswer>;
  answer(question: unknown, options?: unknown): Promise<RagAnswerResult>;
  async answer(
    question: unknown,
    options: unknown = {},
  ): Promise<RagAnswerResult> {
    const input = questionSchema.safeParse(question);
    if (!input.success) throw new RagAnswerError('INVALID_QUESTION');
    const parsed = optionsSchema.safeParse(options);
    if (!parsed.success) throw new RagAnswerError('INVALID_OPTIONS');
    if (this.closed) throw new RagAnswerError('CLOSED');
    if (parsed.data.mode === undefined && !this.llm)
      throw new RagAnswerError('UNAVAILABLE');
    const { signal, timeoutMs, limit, sourceType, settings } = parsed.data;
    if (signal?.aborted) throw new RagAnswerError('ABORTED');
    if (this.active || admitted.has(this.retrieval))
      throw new RagAnswerError('BUSY');

    const controller = new AbortController();
    const deadline = performance.now() + timeoutMs;
    let stopped: RagAnswerError | undefined;
    let rejectStop!: (error: RagAnswerError) => void;
    const interruption = new Promise<never>((_, reject) => {
      rejectStop = reject;
    });
    const stop = (code: 'TIMEOUT' | 'ABORTED' | 'CLOSED') => {
      if (stopped) return;
      stopped = new RagAnswerError(code);
      rejectStop(stopped);
      controller.abort();
    };
    const check = () => {
      if (!stopped && signal?.aborted) stop('ABORTED');
      if (!stopped && performance.now() >= deadline) stop('TIMEOUT');
      if (stopped) throw stopped;
    };
    const remaining = () =>
      Math.max(1, Math.ceil(deadline - performance.now()));
    const onAbort = () => stop('ABORTED');
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => stop('TIMEOUT'), timeoutMs);
    this.cancelActive = () => stop('CLOSED');
    admitted.add(this.retrieval);

    const drain = async (work: () => Promise<void>) => {
      try {
        await work();
      } catch {
        this.closed = true;
        this.drainFailure = new RagAnswerError('DRAIN_FAILED');
        throw this.drainFailure;
      }
    };
    const operation = Promise.resolve()
      .then(async (): Promise<RagAnswerResult> => {
        let phase: 'retrieval' | 'generation' | 'verification' = 'retrieval';
        try {
          check();
          let matches;
          try {
            matches = await this.retrieval.search(input.data, {
              limit,
              sourceType,
              signal: controller.signal,
              timeoutMs: remaining(),
            });
          } finally {
            await drain(() => this.retrieval.whenIdle());
          }
          check();
          const contextOptions = {
            maxContextBytes: this.config.maxContextBytes,
            minSimilarity: this.config.minSimilarity,
          };
          if (parsed.data.mode !== undefined) {
            const semantic =
              parsed.data.mode === 'semantic' &&
              !requiresStrictExtraction(input.data);
            const selected = semantic
              ? selectSemanticEvidence(input.data, matches, contextOptions)
              : {
                  ...selectExtractiveEvidence(
                    prepareRagContext(input.data, matches, contextOptions),
                    matches,
                    this.config.minSimilarity,
                  ),
                  selection: undefined,
                };
            check();
            if ('reason' in selected)
              return {
                status: 'abstained',
                support: 'unverified',
                reason: selected.reason,
              };
            phase = 'verification';
            let valid;
            try {
              valid = await this.retrieval.checkReferences(
                selected.evidence.map(({ reference }) => ({
                  knowledgeSourceId: reference.knowledgeSourceId,
                  generationId: reference.generationId,
                })),
                { signal: controller.signal, timeoutMs: remaining() },
              );
            } finally {
              await drain(() => this.retrieval.whenIdle());
            }
            check();
            if (
              selected.evidence.some(
                ({ reference }) =>
                  !valid.some(
                    (source) =>
                      source.knowledgeSourceId ===
                        reference.knowledgeSourceId.toLowerCase() &&
                      source.generationId ===
                        reference.generationId.toLowerCase(),
                  ),
              )
            )
              return {
                status: 'abstained',
                support: 'unverified',
                reason: 'stale_evidence',
              };
            const evidence = {
              support: 'unverified' as const,
              evidence: selected.evidence,
              consistency: 'unchanged' as const,
            };
            return selected.selection !== undefined
              ? {
                  status: 'evidence',
                  ...evidence,
                  selection: selected.selection,
                }
              : { status: 'extractive', ...evidence };
          }
          const prompt = prepareRagContext(input.data, matches, contextOptions);
          check();
          if (prompt.context.status === 'empty') {
            return {
              status: 'no_evidence',
              references: answerReferencesSchema.parse({
                status: 'no_evidence',
                support: 'unverified',
                coverage: { status: 'unverified', uncited: [] },
                retrieved: prompt.retrievedReferences,
                provided: [],
                cited: [],
                unresolved: [],
              }),
            };
          }
          phase = 'generation';
          const llm = this.llm;
          if (!llm) throw new RagAnswerError('UNAVAILABLE');
          let response;
          try {
            response = await llm.generate({
              prompt,
              settings,
              signal: controller.signal,
              timeoutMs: remaining(),
            });
          } finally {
            await drain(() => llm.whenIdle());
          }
          check();
          if (!response.references) throw new RagAnswerError('LLM_FAILED');
          phase = 'verification';
          let valid;
          try {
            valid = await this.retrieval.checkReferences(
              response.references.provided.map(({ reference }) => ({
                knowledgeSourceId: reference.knowledgeSourceId,
                generationId: reference.generationId,
              })),
              { signal: controller.signal, timeoutMs: remaining() },
            );
          } finally {
            await drain(() => this.retrieval.whenIdle());
          }
          check();
          const invalidated = response.references.provided.filter(
            ({ reference }) =>
              !valid.some(
                (source) =>
                  source.knowledgeSourceId ===
                    reference.knowledgeSourceId.toLowerCase() &&
                  source.generationId === reference.generationId.toLowerCase(),
              ),
          );
          const references = ragAnswerReferencesSchema.parse({
            ...response.references,
            consistency: {
              status: invalidated.length ? 'stale' : 'unchanged',
              invalidated,
            },
          });
          check();
          return {
            ...response,
            references,
            status:
              response.completion === 'output_limit'
                ? 'incomplete'
                : response.completion === 'refused'
                  ? 'refused'
                  : 'generated',
          };
        } catch (error) {
          check();
          if (error instanceof RagAnswerError) {
            const code = errorCodeSchema.safeParse(error.code);
            if (code.success) throw new RagAnswerError(code.data);
          }
          if (
            (error instanceof KnowledgeRetrievalError ||
              error instanceof GenerationError) &&
            (error.code === 'TIMEOUT' || error.code === 'ABORTED')
          ) {
            stop(error.code);
            throw new RagAnswerError(error.code);
          }
          throw new RagAnswerError(
            phase === 'retrieval'
              ? 'RETRIEVAL_FAILED'
              : phase === 'verification'
                ? 'VERIFICATION_FAILED'
                : 'LLM_FAILED',
          );
        }
      })
      .finally(() => {
        this.active = undefined;
        this.cancelActive = undefined;
        admitted.delete(this.retrieval);
      });
    this.active = operation;
    try {
      return await Promise.race([operation, interruption]);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  async whenIdle(): Promise<void> {
    await this.active?.catch(() => {});
    if (this.drainFailure) throw new RagAnswerError('DRAIN_FAILED');
  }

  /** Drain only this composition; the shared retriever remains owned by Knowledge. */
  close(): Promise<void> {
    if (!this.closing) {
      this.closed = true;
      this.cancelActive?.();
      this.closing = this.whenIdle();
    }
    return this.closing;
  }

  onModuleDestroy(): Promise<void> {
    return this.close();
  }
}
