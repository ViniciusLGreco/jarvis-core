import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { Tokenizer } from '@huggingface/tokenizers';
import { InferenceSession, Tensor } from 'onnxruntime-node';
import { z } from 'zod';
import {
  EmbeddingError,
  multilingualE5SmallProfile,
  parseEmbeddingModel,
  type EmbeddingProvider,
  type ExactEmbeddingTokenizer,
  type PreparedEmbeddingInput,
} from './embedding-contract.js';
import { EmbeddingClient } from './embedding-client.js';

export const LOCAL_E5_REVISION = '761b726dd34fb83930e26aab4e9ac3899aa1fa78';
export const LOCAL_E5_MODEL = parseEmbeddingModel({
  ...multilingualE5SmallProfile(LOCAL_E5_REVISION),
  modelId: 'Xenova/multilingual-e5-small',
  preprocessingVersion: 'e5-q8-prefix-mean-pooling-l2-v1',
});

/** Immutable Hub revision/LFS identities; assets stay outside version control. */
export const LOCAL_E5_ARTIFACTS = Object.freeze(
  [
    {
      file: 'config.json',
      bytes: 658,
      sha256:
        'cb99455288675345e1a4f411438d5d0adbba5fbd3a67ea4fb03c015433b996c1',
    },
    {
      file: 'tokenizer.json',
      bytes: 17_082_730,
      sha256:
        '0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39',
    },
    {
      file: 'tokenizer_config.json',
      bytes: 443,
      sha256:
        'a1d6bc8734a6f635dc158508bef000f8e2e5a759c7d92f984b2c86e5ff53425b',
    },
    {
      file: 'onnx/model_quantized.onnx',
      bytes: 118_308_185,
      sha256:
        'f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193',
    },
  ].map((artifact) => Object.freeze(artifact)),
);

export function assertLocalEmbeddingMemory(): void {
  if (os.freemem() < 3 * 2 ** 30) throw new EmbeddingError('PROVIDER_FAILED');
}

function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) throw new EmbeddingError('ABORTED');
}

/** Single-batch mean pooling; masked positions never contribute to the mean. */
export function meanPoolAndNormalize(
  hidden: Float32Array,
  dimensions: readonly number[],
  mask: readonly number[],
): readonly number[] {
  if (
    dimensions.length !== 3 ||
    dimensions[0] !== 1 ||
    dimensions[1] !== mask.length ||
    dimensions[2] !== 384 ||
    mask.length < 1 ||
    mask.length > 512 ||
    hidden.length !== mask.length * 384 ||
    mask.some((value) => value !== 0 && value !== 1)
  )
    throw new EmbeddingError('INVALID_VECTOR');
  const count = mask.reduce((sum, value) => sum + value, 0);
  if (!count) throw new EmbeddingError('INVALID_VECTOR');
  const vector = Array<number>(384).fill(0);
  for (let token = 0; token < mask.length; token++) {
    for (let component = 0; component < 384; component++) {
      const value = hidden[token * 384 + component];
      if (!Number.isFinite(value)) throw new EmbeddingError('INVALID_VECTOR');
      if (mask[token]) vector[component] += value / count;
    }
  }
  const norm = Math.hypot(...vector);
  if (!Number.isFinite(norm) || norm === 0)
    throw new EmbeddingError('INVALID_VECTOR');
  return Object.freeze(vector.map((value) => value / norm));
}

export class LocalE5Tokenizer implements ExactEmbeddingTokenizer {
  readonly modelId = LOCAL_E5_MODEL.modelId;
  readonly revision = LOCAL_E5_REVISION;
  readonly counting = 'exact' as const;

  constructor(private readonly tokenizer: Pick<Tokenizer, 'encode'>) {}

  async encode(
    text: string,
    options: Parameters<ExactEmbeddingTokenizer['encode']>[1],
  ) {
    checkAbort(options.signal);
    if (
      !options.addSpecialTokens ||
      options.truncation !== false ||
      options.padding !== false
    ) {
      throw new EmbeddingError('INVALID_TOKENIZATION');
    }
    try {
      // Tokenizers.js encode has no max_length/truncation: all IDs are returned.
      const encoded = this.tokenizer.encode(text, { add_special_tokens: true });
      checkAbort(options.signal);
      return { tokenIds: encoded.ids, truncated: false as const };
    } catch {
      checkAbort(options.signal);
      throw new EmbeddingError('TOKENIZER_FAILED');
    }
  }
}

type E5Session = Pick<InferenceSession, 'release' | 'inputNames'> & {
  run(
    feeds: InferenceSession.FeedsType,
    fetches: InferenceSession.FetchesType,
  ): Promise<InferenceSession.ReturnType>;
};

export class LocalE5Provider implements EmbeddingProvider {
  readonly model = LOCAL_E5_MODEL;
  private closed = false;
  private busy = false;
  private active?: ReturnType<InferenceSession['run']>;

  constructor(private readonly session: E5Session) {}

  async embed(
    input: PreparedEmbeddingInput,
    { signal }: { signal: AbortSignal },
  ) {
    checkAbort(signal);
    if (this.closed || this.busy) throw new EmbeddingError('PROVIDER_FAILED');
    if (
      Object.entries(this.model).some(
        ([key, value]) => input.model[key as keyof typeof this.model] !== value,
      ) ||
      (input.kind !== 'document' && input.kind !== 'query') ||
      !input.text.startsWith(
        input.kind === 'document'
          ? this.model.documentPrefix
          : this.model.queryPrefix,
      ) ||
      input.tokenCount !== input.tokenIds.length ||
      input.tokenCount < 1 ||
      input.tokenCount > 512 ||
      input.tokenIds.some(
        (id) => !Number.isSafeInteger(id) || id < 0 || id >= 250_037,
      )
    )
      throw new EmbeddingError('INVALID_INPUT');
    assertLocalEmbeddingMemory();
    this.busy = true;
    try {
      const shape = [1, input.tokenCount];
      const mask = Array<number>(input.tokenCount).fill(1); // Unpadded unit batch.
      const feeds: Record<string, Tensor> = {
        input_ids: new Tensor(
          'int64',
          BigInt64Array.from(input.tokenIds, (id) => BigInt(id)),
          shape,
        ),
        attention_mask: new Tensor(
          'int64',
          BigInt64Array.from(mask, (value) => BigInt(value)),
          shape,
        ),
      };
      if (this.session.inputNames.includes('token_type_ids')) {
        feeds.token_type_ids = new Tensor(
          'int64',
          new BigInt64Array(input.tokenCount),
          shape,
        );
      }
      this.active = this.session.run(feeds, ['last_hidden_state']);
      const outputs = await this.active;
      checkAbort(signal);
      const hidden = outputs.last_hidden_state;
      if (!hidden || !(hidden.data instanceof Float32Array))
        throw new EmbeddingError('INVALID_VECTOR');
      return meanPoolAndNormalize(hidden.data, hidden.dims, mask);
    } catch (error) {
      checkAbort(signal);
      if (error instanceof EmbeddingError) throw error;
      throw new EmbeddingError('PROVIDER_FAILED');
    } finally {
      this.busy = false;
      this.active = undefined;
    }
  }

  /** Native work finishes cooperatively before releasing the session. */
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    try {
      await this.active;
    } catch {
      /* The operation reports a safe failure. */
    }
    try {
      await this.session.release();
    } catch {
      throw new EmbeddingError('PROVIDER_FAILED');
    }
  }
}

const configSchema = z.object({
  model_type: z.literal('bert'),
  hidden_size: z.literal(384),
  max_position_embeddings: z.literal(512),
  vocab_size: z.literal(250_037),
});

/** Local bytes only. No Hub client, downloader, env config, Nest or database. */
export async function createLocalE5(directory: string, signal?: AbortSignal) {
  checkAbort(signal);
  assertLocalEmbeddingMemory();
  let session: InferenceSession | undefined;
  try {
    const buffers = new Map<string, Buffer>();
    for (const artifact of LOCAL_E5_ARTIFACTS) {
      checkAbort(signal);
      const buffer = await readFile(path.join(directory, artifact.file));
      if (
        buffer.length !== artifact.bytes ||
        createHash('sha256').update(buffer).digest('hex') !== artifact.sha256
      ) {
        throw new EmbeddingError('INVALID_MODEL');
      }
      buffers.set(artifact.file, buffer);
    }
    configSchema.parse(
      JSON.parse(buffers.get('config.json')!.toString('utf8')),
    );
    const definition = JSON.parse(
      buffers.get('tokenizer.json')!.toString('utf8'),
    ) as Record<string, unknown>;
    const tokenizerConfig: unknown = JSON.parse(
      buffers.get('tokenizer_config.json')!.toString('utf8'),
    );
    const tokenizer = new LocalE5Tokenizer(
      new Tokenizer(definition, tokenizerConfig),
    );
    checkAbort(signal);
    assertLocalEmbeddingMemory();
    session = await InferenceSession.create(
      buffers.get('onnx/model_quantized.onnx')!,
      {
        executionProviders: ['cpu'],
        executionMode: 'sequential',
        intraOpNumThreads: 2,
        interOpNumThreads: 1,
        logSeverityLevel: 4,
      },
    );
    checkAbort(signal);
    if (
      !session.inputNames.includes('input_ids') ||
      !session.inputNames.includes('attention_mask') ||
      session.inputNames.some(
        (name) =>
          !['input_ids', 'attention_mask', 'token_type_ids'].includes(name),
      ) ||
      !session.outputNames.includes('last_hidden_state')
    )
      throw new EmbeddingError('INVALID_MODEL');
    const provider = new LocalE5Provider(session);
    return {
      client: new EmbeddingClient(provider, tokenizer),
      tokenizer,
      provider,
      close: () => provider.close(),
    };
  } catch (error) {
    if (session) await session.release().catch(() => {});
    checkAbort(signal);
    if (error instanceof EmbeddingError) throw error;
    throw new EmbeddingError('INVALID_MODEL');
  }
}
