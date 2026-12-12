import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  excerptSchema,
  referenceSchema,
  validTextSchema,
} from '../src/answer-generation/llm-contract.js';

/** Isolated proposal; not an HTTP contract or an application selector. */
export const COMPOSITE_VERSION = 'explicit-record-composite-prototype-v1';
const idPattern = '[A-Z][A-Z0-9]{0,31}-[0-9]{1,8}';
const identifier = z.string().regex(new RegExp(`^${idPattern}$`));
const key = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,31}$/);
const offset = z.int().min(0).max(65_536);
const range = z.strictObject({ startOffset: offset, endOffset: offset });
const identity = z.strictObject({
  knowledgeSourceId: z.uuid(),
  generationId: z.uuid(),
  sourceRevision: z.string().min(1).max(80),
  sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
  chunkingVersion: z.string().min(1).max(80),
});
const snapshotSchema = identity.extend({
  content: validTextSchema.max(65_536),
});
const currentSchema = identity.extend({ published: z.boolean() });
const requestSchema = z.strictObject({
  identifier,
  requiredKeys: z.array(key).min(1).max(16),
});
const budgetSchema = z.int().min(256).max(65_536);
const scopeSchema = z.strictObject({
  identifier,
  range,
  heading: range,
  attributes: z.array(z.strictObject({ key, range })).min(1).max(64),
});
const compositeSchema = z.strictObject({
  version: z.literal(COMPOSITE_VERSION),
  trust: z.literal('untrusted'),
  support: z.literal('unverified'),
  snapshot: identity,
  manifestHash: z.string().regex(/^[a-f0-9]{64}$/),
  scope: scopeSchema,
  fragments: z
    .array(
      z.strictObject({
        // Original complete block identity. Text below belongs to range, not reference.
        reference: referenceSchema,
        range,
        text: validTextSchema.max(65_536),
      }),
    )
    .min(1)
    .max(20),
});
export type CompositeEvidence = z.infer<typeof compositeSchema>;
export type CompositeSnapshot = z.infer<typeof snapshotSchema>;
export type CompositeCurrent = z.infer<typeof currentSchema>;
type Scope = z.infer<typeof scopeSchema>;
type Block = z.infer<typeof excerptSchema>;
export class CompositeRefusal extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
function refuse(code: string): never {
  throw new CompositeRefusal(code);
}
export function compositeHash(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : refuse('invalid_contract');
}
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

// Snapshot of the current extractor's finite lexical veto, not semantic resolution.
// Kept local to this experiment; no application module is changed or bypassed.
const ambiguousWords = new Set(
  (
    'ele ela eles elas seu sua seus suas dele dela deles delas nele nela neles nelas ' +
    'este esta estes estas esse essa esses essas deste desta desse dessa aquele ' +
    'aquela aqueles aquelas ambos ambas respectivamente igual iguais diferente ' +
    'diferentes exceto salvo mesmo mesma mesmos mesmas comparar compare comparacao ' +
    'comparado versus vs'
  ).split(' '),
);
function ambiguousValue(text: string): boolean {
  return [
    ...text
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .matchAll(/\p{L}+/gu),
  ].some(([word]) => ambiguousWords.has(word));
}

/** Narrow, explicit record grammar, NOT an arbitrary Markdown ownership heuristic. */
function scopesOf(content: string): Scope[] {
  if (
    [...content.matchAll(/[\p{L}\p{N}_]+[\p{Pd}][\p{L}\p{N}_\p{Pd}]+/gu)].some(
      ([token]) =>
        /\p{N}/u.test(token) && !new RegExp(`^${idPattern}$`).test(token),
    )
  )
    refuse('ambiguous_identifier');
  const scopes: Scope[] = [];
  let open: Scope | undefined;
  let position = 0;
  for (const raw of content.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
    const line = raw.replace(/\r?\n$/, '');
    const endOffset = position + raw.length;
    const heading = new RegExp(`^## (${idPattern})$`).exec(line);
    if (heading) {
      if (open) refuse('incomplete_section');
      open = {
        identifier: heading[1]!,
        range: { startOffset: position, endOffset: 0 },
        heading: { startOffset: position, endOffset },
        attributes: [],
      };
    } else if (line === '<!-- /record -->') {
      if (!open || !open.attributes.length) refuse('incomplete_section');
      open.range.endOffset = endOffset;
      scopes.push(open);
      open = undefined;
    } else if (line.trim()) {
      // Unsupported structures are refused, never interpreted as record delimiters.
      if (/^\s*[#>`~<]/u.test(line)) {
        if (open || !/^# [^#\r\n]+$/u.test(line))
          refuse('unsupported_structure');
      } else if (open) {
        const attribute = /^([A-Za-z][A-Za-z0-9_-]{0,31}): (\S.*)$/u.exec(line);
        if (!attribute) refuse('unsupported_structure');
        if (ambiguousValue(attribute[2]!)) refuse('ambiguous_attribute');
        if (
          open.attributes.length === 64 ||
          open.attributes.some(
            (item) => item.key.toLowerCase() === attribute[1]!.toLowerCase(),
          )
        )
          refuse('ambiguous_attribute');
        open.attributes.push({
          key: attribute[1]!,
          range: { startOffset: position, endOffset },
        });
      }
      // Plain text outside a closed record remains unowned.
    }
    position = endOffset;
  }
  if (open) refuse('incomplete_section');
  const occurrences = [...content.matchAll(new RegExp(idPattern, 'g'))];
  // Any extra occurrence (including a cross-reference in a value) is conservative refusal.
  if (
    occurrences.length !== scopes.length ||
    new Set(scopes.map((scope) => scope.identifier)).size !== scopes.length
  )
    refuse('ambiguous_identifier');
  if (!scopes.length) refuse('no_explicit_scope');
  return scopes;
}

/**
 * Inputs are TRUSTED full synthetic snapshot/catalog, captured by value.
 * Hashes detect mismatch, not authority. A caller-supplied document is not publication proof.
 * No I/O, tokenizer, model, question parsing or generated claims.
 */
export function createCompositeVerifier(
  snapshotValue: unknown,
  catalogValue: unknown,
) {
  const snapshot = parse(snapshotSchema, snapshotValue);
  const catalog = parse(z.array(excerptSchema).min(1).max(384), catalogValue);
  if (
    Buffer.byteLength(snapshot.content, 'utf8') > 65_536 ||
    compositeHash(snapshot.content) !== snapshot.sourceHash
  )
    refuse('snapshot_integrity');
  const boundaries = new Map<number, number>();
  let count = 0;
  for (const part of new Intl.Segmenter('pt', {
    granularity: 'grapheme',
  }).segment(snapshot.content))
    boundaries.set(part.index, count++);
  boundaries.set(snapshot.content.length, count);
  let covered = 0;
  let previous: Block | undefined;
  for (const [index, block] of catalog.entries()) {
    const r = block.reference;
    const start = boundaries.get(r.startOffset);
    const end = boundaries.get(r.endOffset);
    if (
      r.knowledgeSourceId !== snapshot.knowledgeSourceId ||
      r.generationId !== snapshot.generationId ||
      r.index !== index ||
      start === undefined ||
      end === undefined ||
      end <= start ||
      end - start > 256 ||
      block.text !== snapshot.content.slice(r.startOffset, r.endOffset) ||
      r.startOffset > covered ||
      (previous !== undefined &&
        (r.startOffset <= previous.reference.startOffset ||
          r.endOffset <= covered))
    )
      refuse('catalog_integrity');
    covered = r.endOffset;
    previous = block;
  }
  if (covered !== snapshot.content.length) refuse('catalog_integrity');
  const scopes = scopesOf(snapshot.content);
  // Section boundaries, including CRLF, must also be whole grapheme boundaries.
  if (
    scopes.some((scope) =>
      [
        scope.range,
        scope.heading,
        ...scope.attributes.map((a) => a.range),
      ].some(
        (r) => !boundaries.has(r.startOffset) || !boundaries.has(r.endOffset),
      ),
    )
  )
    refuse('scope_integrity');
  const { content: _content, ...identityValue } = snapshot;
  const manifestHash = compositeHash(
    JSON.stringify({
      version: COMPOSITE_VERSION,
      snapshot: identityValue,
      scopes,
      catalog,
    }),
  );
  function checkCurrent(value: unknown): void {
    const { published, ...current } = parse(currentSchema, value);
    if (!published || !same(current, identityValue)) refuse('stale_evidence');
  }
  function compose(
    requestValue: unknown,
    currentValue: unknown,
    maxBytes = 65_536,
  ): CompositeEvidence {
    const request = parse(requestSchema, requestValue);
    const budget = parse(budgetSchema, maxBytes);
    checkCurrent(currentValue);
    const scope = scopes.find((s) => s.identifier === request.identifier);
    if (!scope) refuse('missing_scope');
    if (
      request.requiredKeys.some(
        (requested) => !scope.attributes.some((a) => a.key === requested),
      )
    )
      refuse('missing_attribute');
    const fragments: CompositeEvidence['fragments'] = [];
    let cursor = scope.range.startOffset;
    for (const block of catalog) {
      const startOffset = Math.max(cursor, block.reference.startOffset);
      const endOffset = Math.min(
        scope.range.endOffset,
        block.reference.endOffset,
      );
      if (startOffset >= endOffset) continue;
      if (startOffset !== cursor) refuse('scope_gap');
      fragments.push({
        reference: block.reference,
        range: { startOffset, endOffset },
        text: snapshot.content.slice(startOffset, endOffset),
      });
      cursor = endOffset;
      if (cursor === scope.range.endOffset) break;
    }
    if (cursor !== scope.range.endOffset) refuse('scope_gap');
    if (fragments.length > 20) refuse('fragment_budget');
    const result = parse(compositeSchema, {
      version: COMPOSITE_VERSION,
      trust: 'untrusted',
      support: 'unverified',
      snapshot: identityValue,
      manifestHash,
      scope,
      fragments,
    });
    if (Buffer.byteLength(JSON.stringify(result), 'utf8') > budget)
      refuse('context_budget');
    return structuredClone(result);
  }
  function verify(
    value: unknown,
    requestValue: unknown,
    currentValue: unknown,
    maxBytes = 65_536,
  ): CompositeEvidence {
    const evidence = parse(compositeSchema, value);
    // Bind to the server-owned request, never derive the intended entity from evidence.
    const expected = compose(requestValue, currentValue, maxBytes);
    if (!same(evidence, expected)) refuse('evidence_integrity');
    return expected;
  }
  return { compose, verify };
}
