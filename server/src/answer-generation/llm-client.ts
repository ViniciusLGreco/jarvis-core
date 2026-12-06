import { isDeepStrictEqual } from 'node:util';
import { assessAnswerReferences } from './answer-references.js';
import {
  GenerationError,
  llmRequestSchema,
  llmResultSchema,
  providerIdentitySchema,
  providerFailureCodeSchema,
  type LlmProvider,
  type LlmProviderIdentity,
  type ProductionLlmResult,
  type SimulationLlmResult,
} from './llm-contract.js';

/** No grant/boolean can enable remote egress in this stage. */
export const CONTEXT_TRANSMISSION_POLICY = Object.freeze({
  remote: 'denied',
  futureAuthorizationRequires: Object.freeze([
    'explicit-owner-approval',
    'provider-model-and-destination',
    'approved-data-scope-and-minimization',
    'retention-and-training-policy',
    'credential-and-transport-review',
  ]),
});

/** No default provider, HTTP wiring, env reads, logging or automatic retries. */
export class LlmClient {
  private readonly identity: LlmProviderIdentity;
  private active?: Promise<unknown>;

  constructor(private readonly provider: LlmProvider) {
    const parsed = providerIdentitySchema.safeParse(provider.identity);
    if (!parsed.success || typeof provider.generate !== 'function')
      throw new GenerationError('INVALID_PROVIDER');
    this.identity = parsed.data;
  }

  generate(request: unknown): Promise<ProductionLlmResult> {
    return this.run(request, 'production') as Promise<ProductionLlmResult>;
  }

  /** Explicit opt-in and a distinct result discriminant; never a production answer. */
  simulate(request: unknown): Promise<SimulationLlmResult> {
    return this.run(request, 'simulation') as Promise<SimulationLlmResult>;
  }

  /** Wait for an adapter still settling after caller timeout/cancellation. */
  async whenIdle(): Promise<void> {
    await this.active?.catch(() => {});
  }

  private async run(
    request: unknown,
    purpose: 'production' | 'simulation',
  ): Promise<ProductionLlmResult | SimulationLlmResult> {
    const parsed = llmRequestSchema.safeParse(request);
    if (!parsed.success) throw new GenerationError('INVALID_REQUEST');
    // Fail closed before passing any question/context to an adapter.
    if (this.identity.execution === 'remote')
      throw new GenerationError('REMOTE_NOT_AUTHORIZED');
    if (
      (this.identity.execution === 'simulation') !==
      (purpose === 'simulation')
    )
      throw new GenerationError('SIMULATION_ONLY');
    if (parsed.data.signal?.aborted) throw new GenerationError('ABORTED');
    if (this.active) throw new GenerationError('BUSY');

    const { signal, timeoutMs } = parsed.data;
    const controller = new AbortController();
    const deadline = performance.now() + timeoutMs;
    let stopped: GenerationError | undefined;
    let rejectStop!: (error: GenerationError) => void;
    const interruption = new Promise<never>((_, reject) => {
      rejectStop = reject;
    });
    const stop = (code: 'TIMEOUT' | 'ABORTED') => {
      if (stopped) return;
      stopped = new GenerationError(code);
      rejectStop(stopped);
      controller.abort();
    };
    const check = () => {
      if (!stopped && signal?.aborted) stop('ABORTED');
      if (!stopped && performance.now() >= deadline) stop('TIMEOUT');
      if (stopped) throw stopped;
    };
    const onAbort = () => stop('ABORTED');
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => stop('TIMEOUT'), timeoutMs);
    const operation = Promise.resolve()
      .then(async () => {
        check();
        const identity = providerIdentitySchema.safeParse(
          this.provider.identity,
        );
        if (!identity.success || !this.matchesIdentity(identity.data))
          throw new GenerationError('INVALID_PROVIDER');
        let result: unknown;
        try {
          result = await this.provider.generate({
            ...parsed.data,
            signal: controller.signal,
            timeoutMs: Math.max(1, Math.ceil(deadline - performance.now())),
          });
        } catch (error) {
          check();
          if (error instanceof GenerationError) {
            const code = providerFailureCodeSchema.safeParse(error.code);
            // Reconstruct fixed diagnostics; never preserve message/cause/fields.
            if (code.success) throw new GenerationError(code.data);
          }
          throw new GenerationError('PROVIDER_FAILED');
        }
        check();
        const output = llmResultSchema.safeParse(result);
        if (!output.success || !this.matchesIdentity(output.data.provider))
          throw new GenerationError('INVALID_RESPONSE');
        if (output.data.references !== undefined) {
          const expected = assessAnswerReferences(
            output.data.text,
            parsed.data.prompt,
          );
          // Older producers may omit coverage; supplied metadata must still match.
          if (output.data.references.coverage === undefined)
            delete expected.coverage;
          if (!isDeepStrictEqual(output.data.references, expected))
            throw new GenerationError('INVALID_RESPONSE');
        }
        check();
        return { ...output.data, purpose };
      })
      .finally(() => {
        this.active = undefined;
      });
    this.active = operation;
    try {
      return await Promise.race([operation, interruption]);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      // A non-cooperative adapter retains admission until it actually settles.
      // Promise.race also observes late rejections; late results are discarded.
    }
  }

  private matchesIdentity(identity: LlmProviderIdentity): boolean {
    return (
      identity.providerId === this.identity.providerId &&
      identity.modelId === this.identity.modelId &&
      identity.execution === this.identity.execution
    );
  }
}
