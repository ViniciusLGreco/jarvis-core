import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  digest,
  loadEvaluationTokenizer,
  runChunkingEvaluation,
} from './chunking-evaluation.js';
import { CHUNKING_EVALUATION_FIXTURES } from './chunking-evaluation.fixtures.js';
vi.mock('onnxruntime-node', () => {
  throw new Error('Native inference forbidden in evaluation.');
});
const enabled = process.env.JARVIS_CHUNKING_EVALUATION === '1';
const directory = process.env.JARVIS_PROTOTYPE_TOKENIZER_DIRECTORY;
describe.skipIf(!enabled)(
  '7.12D local reproducible comparative evaluation',
  () => {
    it('measures only synthetic fixtures with the verified existing tokenizer', async () => {
      if (!directory) throw new Error('Explicit tokenizer directory required.');
      const root = path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        '../..',
      );
      const head = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: root,
        encoding: 'utf8',
      }).trim();
      const comparisonBase = '1a83f60440deade969a9d626965a6300111df228';
      const protectedFiles = [
        'server/src',
        'src',
        'server/prototypes/linguistic-packing.ts',
        'server/prototypes/linguistic-boundaries.ts',
        'server/prototypes/linguistic-chunker.ts',
        'server/prototypes/linguistic-e5-budget.ts',
      ];
      execFileSync(
        'git',
        ['diff', '--exit-code', comparisonBase, '--', ...protectedFiles],
        { cwd: root, stdio: 'pipe' },
      );
      const tokenizer = await loadEvaluationTokenizer(directory);
      // Generic warmup precedes the per-fixture warmup; neither contributes timing samples.
      tokenizer.encode('passage: Exemplo sintético de aquecimento.');
      tokenizer.encode('passage: Ciência e atenção ao contexto.');
      const report = await runChunkingEvaluation(tokenizer, (message) =>
        console.info(message),
      );
      const prototypeHashes: Record<string, string> = {};
      for (const file of protectedFiles.slice(2))
        prototypeHashes[file] = createHash('sha256')
          .update(await readFile(path.join(root, file)))
          .digest('hex');
      const artifact = {
        schemaVersion: 1,
        environment: {
          head,
          comparisonBase,
          measuredAtUtc: new Date().toISOString(),
          node: process.version,
          v8: process.versions.v8,
          icu: process.versions.icu,
          unicode: process.versions.unicode,
          platform: process.platform,
          arch: process.arch,
          osRelease: os.release(),
          logicalCpus: os.cpus().length,
          cpuModel: os.cpus()[0]?.model,
          tokenizerImplementation: tokenizer.implementation,
          artifacts: tokenizer.artifacts,
          prototypeHashes,
        },
        corpusSha256: digest(JSON.stringify(CHUNKING_EVALUATION_FIXTURES)),
        ...report,
      };
      const output = path.join(root, '.cache', 'chunking-evaluation-712d');
      await mkdir(output, { recursive: true });
      await writeFile(
        path.join(output, 'report.json'),
        JSON.stringify(artifact, null, 2) + '\n',
        'utf8',
      );
      expect(report.results).toHaveLength(38);
      expect(
        report.results.every((r) =>
          Object.values(r.variants).every(
            (v) => !v.quality || v.quality.integrityValid,
          ),
        ),
      ).toBe(true);
      console.info(
        JSON.stringify({
          artifact: '.cache/chunking-evaluation-712d/report.json',
          corpusSha256: artifact.corpusSha256,
          actualEncodeCalls: artifact.actualBenchmarkEncodeCalls,
          maxRssKiB: artifact.processMemoryDiagnostic.maxRssKiB,
        }),
      );
    }, 240_000);
  },
);
