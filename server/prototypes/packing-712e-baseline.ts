/** Test/evaluation only: replay our own pinned Git source without a second implementation. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { z } from 'zod';
import ts from 'typescript';
import * as contract from '../src/knowledge/embedding-contract.js';
import * as budget from '../src/knowledge/embedding-token-budget.js';
import * as model from '../src/knowledge/local-e5-profile.js';
import type { KnowledgeTextChunk } from '../src/knowledge/text-chunker.js';
import * as boundaries from './linguistic-boundaries.js';
import * as chunker from './linguistic-chunker.js';

export type PackingCall = (
  source: unknown,
  tokenizer: contract.ExactEmbeddingTokenizer | undefined,
  options?: unknown,
  signal?: AbortSignal,
) => Promise<{
  profile: { version: string };
  chunks: (KnowledgeTextChunk & { tokenCount: number })[];
  tokenizationCalls: number;
  workUnits: number;
  cache?: {
    intervalHits: number;
    textHits: number;
    textEntries: number;
    textKeyBytes: number;
    intervalEntries: number;
  };
}>;
export function loadPinnedPackingBaseline(): PackingCall {
  const source = execFileSync(
    'git',
    [
      'show',
      '1a83f60440deade969a9d626965a6300111df228:server/prototypes/linguistic-packing.ts',
    ],
    { encoding: 'utf8' },
  );
  if (
    createHash('sha256').update(source, 'utf8').digest('hex') !==
    'a6557b2902c7cbe30db9a96e70d80507f464ded36da2d812ad621bd7c3ee2ea9'
  )
    throw new Error('Pinned baseline integrity mismatch.');
  const imports: Record<string, unknown> = {
    zod: { z },
    '../src/knowledge/embedding-contract.js': contract,
    '../src/knowledge/embedding-token-budget.js': budget,
    '../src/knowledge/local-e5-profile.js': model,
    './linguistic-boundaries.js': boundaries,
    './linguistic-chunker.js': chunker,
  };
  const module = { exports: {} as Record<string, unknown> };
  const javascript = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2023,
    },
  }).outputText;
  // Not a sandbox for untrusted input. Only the SHA-256-pinned repository source
  // above is executed, resolving exclusively the known pure dependencies.
  runInNewContext(
    javascript,
    {
      exports: module.exports,
      module,
      Buffer,
      process: {
        versions: {
          icu: process.versions.icu,
          unicode: process.versions.unicode,
        },
      },
      require(name: string) {
        if (!Object.hasOwn(imports, name))
          throw new Error('Unexpected baseline import.');
        return imports[name];
      },
    },
    { timeout: 1000, filename: 'pinned-linguistic-packing-v1.cjs' },
  );
  if (
    module.exports.LINGUISTIC_PACKING_VERSION !==
      'linguistic-packed-e5-prototype-v1' ||
    typeof module.exports.chunkLinguisticTextPacked !== 'function'
  )
    throw new Error('Unexpected baseline exports.');
  return module.exports.chunkLinguisticTextPacked as PackingCall;
}
