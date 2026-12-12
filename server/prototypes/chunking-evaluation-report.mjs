/** Render only the synthetic evaluation artifact; no model/app imports or measurements. */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const folder = path.join(root, '.cache', 'chunking-evaluation-712d');
const report = JSON.parse(
  await readFile(path.join(folder, 'report.json'), 'utf8'),
);
if (
  report.schemaVersion !== 1 ||
  report.results.length !== 38 ||
  !/^[a-f0-9]{64}$/u.test(report.corpusSha256)
)
  throw new Error('Unexpected evaluation artifact.');
const variants = ['v1', 'candidate'];
const sum = (rows, fn) => rows.reduce((n, row) => n + fn(row), 0);
const rounded = (n) => Math.round(n * 1000) / 1000;
const paired = (rows) =>
  rows.filter((r) => variants.every((v) => r.variants[v].withinWorkerEnvelope));
const aggregate = (rows) =>
  Object.fromEntries(
    variants.map((variant) => [
      variant,
      {
        documents: rows.length,
        produced: rows.filter((r) => r.variants[variant].quality).length,
        eligible: rows.filter((r) => r.variants[variant].withinWorkerEnvelope)
          .length,
        refusals: rows
          .filter((r) => r.variants[variant].reason)
          .map((r) => ({ id: r.id, reason: r.variants[variant].reason })),
        pairedDocuments: paired(rows).length,
        ...Object.fromEntries(
          [
            'blocks',
            'wordCuts',
            'sentenceCuts',
            'paragraphCuts',
            'overlapGraphemes',
          ].map((key) => [
            key,
            sum(paired(rows), (r) => r.variants[variant].quality[key]),
          ]),
        ),
        tokens: sum(paired(rows), (r) => r.variants[variant].totalTokens),
        calls: sum(paired(rows), (r) => r.variants[variant].timing.callsPerRun),
        ...Object.fromEntries(
          ['pipelineMs', 'fragmentationMs', 'tokenizerMs'].map((key) => [
            key,
            rounded(
              sum(paired(rows), (r) => r.variants[variant].timing[key].median),
            ),
          ]),
        ),
      },
    ]),
  );
const primary = report.results.filter((r) => r.cohort === 'primary');
const stress = report.results.filter((r) => r.cohort === 'stress');
const categories = [...new Set(primary.map((r) => r.category))];
const summary = {
  corpusSha256: report.corpusSha256,
  primary: aggregate(primary),
  stress: aggregate(stress),
  categories: Object.fromEntries(
    categories.map((c) => [
      c,
      aggregate(primary.filter((r) => r.category === c)),
    ]),
  ),
  primaryPaired: {
    documents: paired(primary).length,
    fewerBlocks: paired(primary).filter(
      (r) => r.variants.candidate.quality.blocks < r.variants.v1.quality.blocks,
    ).length,
    equalBlocks: paired(primary).filter(
      (r) =>
        r.variants.candidate.quality.blocks === r.variants.v1.quality.blocks,
    ).length,
    moreBlocks: paired(primary).filter(
      (r) => r.variants.candidate.quality.blocks > r.variants.v1.quality.blocks,
    ).length,
    slowerMedianPipeline: paired(primary).filter(
      (r) =>
        r.variants.candidate.timing.pipelineMs.median >
        r.variants.v1.timing.pipelineMs.median,
    ).length,
  },
};
const table = (head, rows) =>
  [
    '| ' + head.join(' | ') + ' |',
    '| ' + head.map(() => '---').join(' | ') + ' |',
    ...rows.map(
      (row) =>
        '| ' +
        row.map((x) => String(x).replaceAll('|', '\\|')).join(' | ') +
        ' |',
    ),
  ].join('\n');
const pair = (r, fn) =>
  variants
    .map((v) => (r.variants[v].quality ? fn(r.variants[v]) : '—'))
    .join(' / ');
const quantile = (values, q) => {
  const s = [...values].sort((a, b) => a - b),
    p = (s.length - 1) * q,
    lo = Math.floor(p),
    hi = Math.ceil(p);
  return rounded(s[lo] + (s[hi] - s[lo]) * (p - lo));
};
const tables = [];
tables.push(
  '## Corpus\n\n' +
    table(
      [
        'ID',
        'Categoria / grupo',
        'Bytes',
        'UTF-16',
        'Grafemas',
        'Características',
      ],
      report.results.map((r) => [
        r.id,
        r.category + ' / ' + r.cohort,
        r.bytes,
        r.utf16,
        r.graphemes,
        r.features,
      ]),
    ),
);
tables.push(
  '## Agregados por categoria\n\n' +
    table(
      [
        'Categoria',
        'Produzidos v1/cand.',
        'Pares elegíveis',
        'Blocos v1/cand.',
        'Palavras',
        'Frases',
        'Parágrafos',
        'Tokens',
        'Pipeline ms',
      ],
      categories.map((c) => {
        const s = summary.categories[c],
          a = s.v1,
          b = s.candidate;
        return [
          c,
          a.produced + '/' + b.produced,
          a.pairedDocuments,
          a.blocks + '/' + b.blocks,
          a.wordCuts + '/' + b.wordCuts,
          a.sentenceCuts + '/' + b.sentenceCuts,
          a.paragraphCuts + '/' + b.paragraphCuts,
          a.tokens + '/' + b.tokens,
          a.pipelineMs + '/' + b.pipelineMs,
        ];
      }),
    ),
);
tables.push(
  '## Métricas por documento\n\n' +
    table(
      [
        'ID',
        'Blocos v1/cand.',
        'Palavras',
        'Frases',
        'Parágrafos',
        'Sobreposição graf.',
        'Tokens totais',
        'Tokens/bloco min–p50–máx. v1 / cand.',
      ],
      report.results.map((r) => [
        r.id,
        pair(r, (v) => v.quality.blocks),
        pair(r, (v) => v.quality.wordCuts),
        pair(r, (v) => v.quality.sentenceCuts),
        pair(r, (v) => v.quality.paragraphCuts),
        pair(r, (v) => v.quality.overlapGraphemes),
        pair(r, (v) => v.totalTokens),
        pair(r, (v) =>
          [
            Math.min(...v.tokenCounts),
            quantile(v.tokenCounts, 0.5),
            Math.max(...v.tokenCounts),
          ].join('–'),
        ),
      ]),
    ),
);
tables.push(
  '## Tempo por documento\n\n' +
    table(
      [
        'ID',
        'Chamadas v1/cand.',
        'Pipeline ms v1/cand.',
        'Pipeline IQR v1 / cand.',
        'Fragmentação ms',
        'Dentro do encoder ms',
      ],
      report.results.map((r) => [
        r.id,
        variants.map((v) => r.variants[v].timing.callsPerRun).join(' / '),
        variants.map((v) => r.variants[v].timing.pipelineMs.median).join(' / '),
        variants
          .map(
            (v) =>
              r.variants[v].timing.pipelineMs.q25 +
              '–' +
              r.variants[v].timing.pipelineMs.q75,
          )
          .join(' / '),
        variants
          .map((v) => r.variants[v].timing.fragmentationMs.median)
          .join(' / '),
        variants
          .map((v) => r.variants[v].timing.tokenizerMs.median)
          .join(' / '),
      ]),
    ),
);
tables.push(
  '## Recusas e saídas fora do envelope\n\n' +
    table(
      ['ID', 'v1', 'Candidato'],
      report.results
        .filter((r) =>
          variants.some((v) => !r.variants[v].withinWorkerEnvelope),
        )
        .map((r) => [
          r.id,
          ...variants.map((v) => {
            const value = r.variants[v];
            return (
              value.reason ??
              (value.withinWorkerEnvelope
                ? 'elegível'
                : `${value.above512} blocos >512; ${value.quality.blocks} blocos; ${r.bytes} bytes`)
            );
          }),
        ]),
    ),
);
tables.push(
  '## Extrator estrito\n\n' +
    table(
      [
        'ID',
        'v1: seleção / atributos presentes',
        'Candidato: seleção / atributos presentes',
      ],
      report.results
        .filter((r) => r.strictApplicable)
        .map((r) => [
          r.id,
          ...variants.map((v) => {
            const s = r.variants[v].strict;
            return (
              s.status +
              (s.reason ? ': ' + s.reason : '') +
              (s.requiredTotal
                ? ` / ${s.requiredPresent}/${s.requiredTotal}`
                : ' / não produzido')
            );
          }),
        ]),
    ),
);
tables.push(
  '## Sensibilidade\n\n' +
    table(
      [
        'ID',
        'Tamanho',
        'Teto blocos',
        'v1: blocos / elegível / >512',
        'Candidato: blocos ou recusa / chamadas',
      ],
      report.sensitivity
        .filter((r) => r.variant === 'v1')
        .map((a) => {
          const b = report.sensitivity.find(
            (r) =>
              r.variant === 'candidate' &&
              r.id === a.id &&
              r.limits.maxChunkSize === a.limits.maxChunkSize &&
              r.limits.maxChunks === a.limits.maxChunks,
          );
          if (!b) throw new Error('Missing sensitivity pair.');
          return [
            a.id,
            a.limits.maxChunkSize,
            a.limits.maxChunks,
            `${a.quality.blocks} / ${a.withinWorkerEnvelope} / ${a.above512}`,
            `${b.reason ?? b.quality.blocks} / ${b.timing.calls}`,
          ];
        }),
    ),
);
tables.push(
  '## Limite E5\n\n' +
    table(
      [
        'Grafemas emoji',
        'Tokens passagem inteira',
        'Tokens/bloco v1',
        'Tokens/bloco candidato',
        'Chamadas candidato',
      ],
      report.tokenThresholds.map((r) => [
        r.graphemes,
        r.fullPassageTokens,
        r.variants[0].tokenCounts.join(', '),
        r.variants[1].tokenCounts.join(', '),
        r.variants[1].calls,
      ]),
    ),
);
await writeFile(
  path.join(folder, 'summary.json'),
  JSON.stringify(summary, null, 2) + '\n',
  'utf8',
);
await writeFile(
  path.join(folder, 'tables.md'),
  tables.join('\n\n') + '\n',
  'utf8',
);
console.log(JSON.stringify(summary));
