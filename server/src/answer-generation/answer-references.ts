import {
  answerReferencesSchema,
  GenerationError,
  ragPromptSchema,
  validTextSchema,
  type AnswerReferences,
  type RagPrompt,
} from './llm-contract.js';

/** Aliases are scoped to this answer's provided excerpts, never source IDs. */
export function providedReferences(prompt: RagPrompt) {
  return prompt.context.excerpts.map(({ reference }, index) => ({
    citationId: `R${index + 1}`,
    reference: { ...reference },
  }));
}

/** Surface markers only: no text rewriting, claim parsing or factual verdict. */
export function assessAnswerReferences(
  text: string,
  prompt: RagPrompt,
): AnswerReferences {
  const input = ragPromptSchema.safeParse(prompt);
  if (!input.success) throw new GenerationError('INVALID_REQUEST');
  if (!validTextSchema.max(65_536).safeParse(text).success)
    throw new GenerationError('INVALID_RESPONSE');
  const provided = providedReferences(input.data);
  const available = new Map(provided.map((item) => [item.citationId, item]));
  const cited = new Map<string, (typeof provided)[number]>();
  const unresolved = new Set<string>();
  let markers = 0;
  for (const match of text.matchAll(/\[([Rr][^[\]\r\n]{0,79})\]/g)) {
    if (++markers > 1_024) throw new GenerationError('INVALID_RESPONSE');
    const id = match[1];
    const reference = available.get(id);
    if (reference) cited.set(id, reference);
    else unresolved.add(id);
  }
  return answerReferencesSchema.parse({
    status:
      provided.length === 0
        ? 'no_evidence'
        : unresolved.size > 0
          ? 'invalid'
          : cited.size === 0
            ? 'missing'
            : 'present',
    support: 'unverified',
    coverage: {
      status: 'unverified',
      uncited: provided.filter((item) => !cited.has(item.citationId)),
    },
    ...(input.data.retrievedReferences === undefined
      ? {}
      : { retrieved: input.data.retrievedReferences }),
    provided,
    cited: [...cited.values()],
    unresolved: [...unresolved],
  });
}
