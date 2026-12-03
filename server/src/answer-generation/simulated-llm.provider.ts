import {
  GenerationError,
  llmRequestSchema,
  type LlmProvider,
  type LlmRequest,
  type LlmResult,
} from './llm-contract.js';

/** Contract fixture only. Never registered as a Nest/runtime production provider. */
export class SimulatedLlmProvider implements LlmProvider {
  readonly identity = Object.freeze({
    providerId: 'simulation-only',
    modelId: 'deterministic-contract-v1',
    execution: 'simulation' as const,
  });

  generate(request: LlmRequest): Promise<LlmResult> {
    const parsed = llmRequestSchema.safeParse(request);
    if (!parsed.success)
      return Promise.reject(new GenerationError('INVALID_REQUEST'));
    if (parsed.data.signal?.aborted)
      return Promise.reject(new GenerationError('ABORTED'));
    return Promise.resolve({
      text:
        '[SIMULAÇÃO] Contrato validado. Nenhuma resposta real de IA foi gerada. ' +
        (parsed.data.prompt.context.status === 'empty'
          ? 'Não há contexto selecionado como evidência.'
          : 'Há contexto de teste selecionado; seu conteúdo não foi respondido.'),
      provider: this.identity,
      completion: 'completed',
      // No tokenizer/inference ran; do not fabricate consumption.
    });
  }
}
