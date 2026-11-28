import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { performance } from 'node:perf_hooks';

// Standalone synthetic validation; never imports the Nest app or database.
let networkAttempts = 0;
const denyNetwork = () => {
  networkAttempts++;
  throw new Error('NETWORK_FORBIDDEN');
};
globalThis.fetch = denyNetwork;
http.request = http.get = https.request = https.get = denyNetwork;
net.Socket.prototype.connect = denyNetwork;

const directory = process.argv[2];
assert.ok(directory, 'Provide the local model directory explicitly.');
const report = {
  node: process.version,
  platform: process.platform,
  architecture: process.arch,
  realWeights: true,
  cpuThreads: 2,
  batchSize: 1,
  cpuMeasurement:
    'Process CPU user/system times include V8/GC; short Windows samples have coarse resolution. Prefer the warm aggregate.',
  stages: [],
};
let local;
let timer;
let memoryFailure = false;
let peakRssBytes = 0;
let minimumFreeRamBytes = os.freemem();
const controller = new AbortController();
function sample() {
  peakRssBytes = Math.max(peakRssBytes, process.memoryUsage().rss);
  minimumFreeRamBytes = Math.min(minimumFreeRamBytes, os.freemem());
  if (os.freemem() < 3 * 2 ** 30) {
    memoryFailure = true;
    controller.abort();
  }
}
function gate() {
  sample();
  assert.ok(!memoryFailure, 'RAM minimum violated.');
}
async function measured(label, operation) {
  gate();
  const rssBeforeBytes = process.memoryUsage().rss;
  const cpu = process.cpuUsage();
  const start = performance.now();
  const result = await operation();
  const durationMs = performance.now() - start;
  const used = process.cpuUsage(cpu);
  gate();
  const metric = {
    label,
    durationMs,
    cpuUserMs: used.user / 1000,
    cpuSystemMs: used.system / 1000,
    cpuProcessPercent: (used.user + used.system) / (durationMs * 10),
    rssBeforeBytes,
    rssAfterBytes: process.memoryUsage().rss,
  };
  report.stages.push(metric);
  console.log(JSON.stringify(metric));
  return result;
}
function verify(result) {
  assert.equal(result.vector.length, 384);
  assert.ok(result.vector.every(Number.isFinite));
  const norm = Math.hypot(...result.vector);
  assert.ok(Math.abs(norm - 1) < 1e-6);
  return {
    dimensions: result.vector.length,
    norm,
    tokens: result.tokenCount,
    kind: result.kind,
  };
}
try {
  gate();
  timer = setInterval(sample, 10);
  const { createLocalE5, LOCAL_E5_MODEL } =
    await import('../dist/knowledge/local-e5.js');
  local = await measured('cold-load-and-integrity', () =>
    createLocalE5(path.resolve(directory), controller.signal),
  );
  report.model = LOCAL_E5_MODEL;
  const queryText = 'Como observar planetas usando um telescópio?';
  const documentText =
    'Um telescópio permite observar planetas e estrelas no céu noturno.';
  const unrelatedText =
    'Para preparar um bolo, misture farinha, ovos e açúcar e leve ao forno.';
  const options = { signal: controller.signal, timeoutMs: 60_000 };
  const document = await measured('cold-first-document', () =>
    local.client.embedDocument(documentText, options),
  );
  const query = await measured('warm-query', () =>
    local.client.embedQuery(queryText, options),
  );
  const unrelated = await measured('warm-unrelated-document', () =>
    local.client.embedDocument(unrelatedText, options),
  );
  const repeated = await measured('warm-repeat-document', () =>
    local.client.embedDocument(documentText, options),
  );
  report.vectors = [document, query, unrelated, repeated].map(verify);
  const dot = (a, b) =>
    a.reduce((sum, value, index) => sum + value * b[index], 0);
  report.relatedCosine = dot(query.vector, document.vector);
  report.unrelatedCosine = dot(query.vector, unrelated.vector);
  report.repeatMaxDifference = Math.max(
    ...document.vector.map((value, index) =>
      Math.abs(value - repeated.vector[index]),
    ),
  );
  assert.ok(report.relatedCosine > report.unrelatedCosine);
  assert.ok(report.repeatMaxDifference < 1e-6);
  const { prepareEmbeddingInput } =
    await import('../dist/knowledge/embedding-token-budget.js');
  const prepared = await prepareEmbeddingInput(
    LOCAL_E5_MODEL,
    local.tokenizer,
    { kind: 'query', text: queryText },
    controller.signal,
  );
  assert.equal(prepared.text, 'query: ' + queryText);
  assert.equal(prepared.tokenCount, query.tokenCount);
  let exact;
  for (let repetitions = 480; repetitions <= 520; repetitions++) {
    const text = 'a '.repeat(repetitions);
    const encoded = await local.tokenizer.encode('passage: ' + text, {
      addSpecialTokens: true,
      truncation: false,
      padding: false,
      signal: controller.signal,
    });
    if (encoded.tokenIds.length === 512) {
      exact = text;
      break;
    }
  }
  assert.ok(exact, 'No exact boundary fixture found.');
  const boundary = await prepareEmbeddingInput(
    LOCAL_E5_MODEL,
    local.tokenizer,
    { kind: 'document', text: exact },
    controller.signal,
  );
  assert.equal(boundary.tokenCount, 512);
  const boundaryVector = await measured('warm-exact-512-document', () =>
    local.client.embedDocument(exact, options),
  );
  report.boundaryVector = verify(boundaryVector);
  await assert.rejects(local.client.embedDocument(exact + 'a ', options), {
    code: 'TOKEN_LIMIT_EXCEEDED',
  });
  report.exactBoundaryTokens = boundary.tokenCount;
  report.overflowRejected = true;
  const aborted = new AbortController();
  aborted.abort();
  await assert.rejects(
    local.client.embedQuery('Consulta inteiramente sintética.', {
      signal: aborted.signal,
    }),
    { code: 'ABORTED' },
  );
  report.cancellationVerified = true;
  const warmCalls = 50;
  await measured('warm-aggregate-50-unit-documents', async () => {
    for (let index = 0; index < warmCalls; index++) {
      const result = await local.client.embedDocument(documentText, options);
      verify(result);
    }
  });
  report.warmAggregateCalls = warmCalls;
  assert.equal(networkAttempts, 0);
  report.networkAttempts = networkAttempts;
  report.peakRssBytes = peakRssBytes;
  report.minimumFreeRamBytes = minimumFreeRamBytes;
  report.passed = true;
  await fs.writeFile(
    path.join(path.resolve(directory), '..', 'real-inference-report.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  console.log(JSON.stringify({ passed: true, ...report }));
} catch (error) {
  report.passed = false;
  report.failureCode =
    typeof error?.code === 'string' ? error.code : 'VALIDATION_FAILED';
  report.peakRssBytes = peakRssBytes;
  report.minimumFreeRamBytes = minimumFreeRamBytes;
  await fs.writeFile(
    path.join(path.resolve(directory), '..', 'real-inference-report.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  console.error(
    JSON.stringify({ criticalFailure: true, code: report.failureCode }),
  );
  process.exitCode = 1;
} finally {
  clearInterval(timer);
  if (local) await local.close();
}
