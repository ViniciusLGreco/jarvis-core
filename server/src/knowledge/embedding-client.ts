import { z } from 'zod';
import {
  EmbeddingError,
  parseEmbeddingModel,
  validateEmbeddingVector,
  type EmbeddingKind,
  type EmbeddingModel,
  type EmbeddingProvider,
  type ExactEmbeddingTokenizer,
} from './embedding-contract.js';
import { prepareEmbeddingInput } from './embedding-token-budget.js';

const optionsSchema = z.strictObject({
  timeoutMs: z.int().min(1).max(60_000).default(10_000),
  signal: z.instanceof(AbortSignal).optional(),
});

export interface EmbeddingResult {
  readonly model: EmbeddingModel;
  readonly kind: EmbeddingKind;
  readonly tokenCount: number;
  readonly vector: readonly number[];
}

/** Injectable adapters only; construction does not load or contact a model. */
export class EmbeddingClient {
  readonly model: EmbeddingModel;

  constructor(
    private readonly provider: EmbeddingProvider,
    private readonly tokenizer?: ExactEmbeddingTokenizer,
  ) {
    this.model = parseEmbeddingModel(provider.model);
  }

  embedDocument(text: unknown, options?: unknown): Promise<EmbeddingResult> {
    return this.generate('document', text, options);
  }

  embedQuery(text: unknown, options?: unknown): Promise<EmbeddingResult> {
    return this.generate('query', text, options);
  }

  private async generate(
    kind: EmbeddingKind,
    text: unknown,
    options: unknown = {},
  ): Promise<EmbeddingResult> {
    const parsed = optionsSchema.safeParse(options);
    if (!parsed.success) throw new EmbeddingError('INVALID_OPTIONS');
    const { timeoutMs, signal } = parsed.data;
    if (signal?.aborted) throw new EmbeddingError('ABORTED');

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;
    const deadline = new Promise<never>((_, reject) => {
      const fail = (code: 'TIMEOUT' | 'ABORTED') => {
        reject(new EmbeddingError(code));
        controller.abort();
      };
      onAbort = () => fail('ABORTED');
      signal?.addEventListener('abort', onAbort, { once: true });
      timer = setTimeout(() => fail('TIMEOUT'), timeoutMs);
    });

    const operation = async (): Promise<EmbeddingResult> => {
      const input = await prepareEmbeddingInput(
        this.model,
        this.tokenizer,
        { kind, text },
        controller.signal,
      );
      if (controller.signal.aborted) throw new EmbeddingError('ABORTED');
      let vector: unknown;
      try {
        vector = await this.provider.embed(input, {
          signal: controller.signal,
        });
      } catch {
        throw new EmbeddingError(
          controller.signal.aborted ? 'ABORTED' : 'PROVIDER_FAILED',
        );
      }
      if (controller.signal.aborted) throw new EmbeddingError('ABORTED');
      return Object.freeze({
        model: this.model,
        kind,
        tokenCount: input.tokenCount,
        vector: validateEmbeddingVector(vector, this.model.dimensions),
      });
    };

    try {
      return await Promise.race([deadline, operation()]);
    } finally {
      clearTimeout(timer);
      if (onAbort) signal?.removeEventListener('abort', onAbort);
    }
  }
}
