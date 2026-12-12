/** Synthetic corpus declared before measurement. No downloaded/private source content. */
export type EvaluationFixture = {
  id: string;
  category: string;
  cohort: 'primary' | 'stress';
  features: string;
  content: string;
  strict?: { question: string; requiredLiterals: string[] };
};

function paragraphs(
  texts: readonly string[],
  count: number,
  separator = '\n\n',
): string {
  return Array.from({ length: count }, (_, i) => texts[i % texts.length]!).join(
    separator,
  );
}
const prose = [
  'A biblioteca organiza referências de leitura e anotações de estudo. Cada registro mantém o texto enviado pela pessoa responsável. A revisão confere autoria, data e contexto antes de reutilizar uma informação.',
  'Uma decisão técnica precisa registrar o problema, as alternativas e os limites observados. O resultado de um experimento pode orientar o próximo passo, mas não substitui a avaliação no ambiente de uso.',
  'A equipe organiza exemplos acessíveis e documentação de componentes. Contraste, navegação por teclado e mensagens de erro são verificados em situações diferentes, incluindo conteúdo extenso e telas pequenas.',
];
const accent =
  'Ação, ciência, coração, órgão, bênção e frequência exigem atenção. A descrição mantém a pontuação original; não se presume equivalência entre informação incompleta e evidência suficiente.';
const list =
  '# Guia de revisão\n\n## Preparação\n\n- Leia o objetivo e as restrições.\n- Registre dúvidas e critérios verificáveis.\n- Confira dados de entrada e saída.\n\n## Conferência\n\n1. Compare os resultados.\n2. Preserve exemplos e decisões.\n3. Identifique limitações.\n\n';
const web =
  'Página de ajuda — Biblioteca Aberta\nInício | Acervo | Visitas | Contato\n\nHorário de atendimento\nA biblioteca abre de terça a sábado, das 09h às 17h. O balcão recebe solicitações até as 16h30.\n\nAcessibilidade\nHá rampa, espaço de leitura e orientações em texto simples.\n\nLeia também: programação cultural; empréstimos; devoluções.\nRodapé: conteúdo demonstrativo, atualização editorial de exemplo.\n\n';
const conversation = Array.from({ length: 32 }, (_, i) => {
  const minute = String(Math.floor(i / 3)).padStart(2, '0');
  const second = String((i * 17) % 60).padStart(2, '0');
  const speaker = ['Ana', 'Bruno', 'Carla'][i % 3];
  return `[00:${minute}:${second}] ${speaker}: ${prose[i % prose.length]}`;
}).join('\n');

export const CHUNKING_EVALUATION_FIXTURES: readonly EvaluationFixture[] = [
  {
    id: 'note-short',
    category: 'notas',
    cohort: 'primary',
    features: 'nota curta, uma frase',
    content: 'Lembrar de revisar as referências antes da próxima reunião.',
  },
  {
    id: 'note-medium',
    category: 'notas',
    cohort: 'primary',
    features: 'nota média, tarefas e parágrafos',
    content: paragraphs(prose, 5),
  },
  {
    id: 'note-long',
    category: 'notas',
    cohort: 'primary',
    features: 'nota longa, tópicos recorrentes',
    content: paragraphs(prose, 30),
  },
  {
    id: 'document-headings',
    category: 'documentos',
    cohort: 'primary',
    features: 'títulos sem ID, seções e listas',
    content: list.repeat(7),
  },
  {
    id: 'document-paragraphs',
    category: 'documentos',
    cohort: 'primary',
    features: 'parágrafos de comprimentos distintos',
    content: paragraphs(
      [
        prose[0]!,
        'Conclusão parcial: revisar o material.',
        prose[1]! + ' ' + prose[2]!,
      ],
      18,
    ),
  },
  {
    id: 'document-crlf',
    category: 'documentos',
    cohort: 'primary',
    features: 'CRLF, espaços e tabulações',
    content: (
      '  Resumo da sessão\r\n\r\n' +
      prose.join('\r\n\t') +
      '\r\n\r\n'
    ).repeat(6),
  },
  {
    id: 'portuguese-nfc',
    category: 'português',
    cohort: 'primary',
    features: 'acentos NFC, português',
    content: paragraphs([accent, prose[1]!], 15),
  },
  {
    id: 'portuguese-nfd',
    category: 'português',
    cohort: 'primary',
    features: 'mesmo conteúdo em NFD',
    content: paragraphs([accent, prose[1]!], 15).normalize('NFD'),
  },
  {
    id: 'portuguese-abbreviations',
    category: 'português',
    cohort: 'primary',
    features: 'abreviações, decimais, citações e siglas',
    content:
      'A prof. Joana consultou o Dr. Lima às 10h30. O item 2.5 descreve o valor de 3,14 m. Segundo a ata, "a revisão continua amanhã". Ex.: anexos, tabelas e referências da organização.\n\n'.repeat(
        18,
      ),
  },
  {
    id: 'markdown-code',
    category: 'markdown',
    cohort: 'primary',
    features: 'cercas de código e títulos aparentes',
    content: (
      '# Procedimento\n\nTexto introdutório.\n\n```ts\n// # isto é um comentário\nconst exemplo = { total: 3 };\n```\n\n' +
      prose[0] +
      '\n\n'
    ).repeat(9),
  },
  {
    id: 'markdown-table',
    category: 'markdown',
    cohort: 'primary',
    features: 'tabela, links sintéticos e listas',
    content:
      '# Catálogo\n\n| Item | Estado | Observação |\n| --- | --- | --- |\n| Leitura | Em revisão | Documento de exemplo |\n| Registro | Disponível | Sem dados privados |\n\n[Ajuda](https://example.invalid/ajuda) e **orientações**.\n\n- Consultar o índice.\n- Registrar a decisão.\n\n'.repeat(
        12,
      ),
  },
  {
    id: 'markdown-nested',
    category: 'markdown',
    cohort: 'primary',
    features: 'citações e listas aninhadas',
    content: (
      '# Planejamento\n\n> Uma observação literal pode ocupar várias linhas.\n> O contexto continua na linha seguinte.\n\n- Primeira etapa\n  - Verificação de entrada\n  - Conferência da saída\n- Segunda etapa\n\n' +
      prose[2] +
      '\n\n'
    ).repeat(9),
  },
  {
    id: 'web-clean',
    category: 'web',
    cohort: 'primary',
    features: 'texto de página inventada, navegação e rodapé',
    content: web.repeat(5),
  },
  {
    id: 'web-wrapped',
    category: 'web',
    cohort: 'primary',
    features: 'cópia com quebras de linha a cada frase',
    content: web.replaceAll('. ', '.\n').repeat(6),
  },
  {
    id: 'web-noisy',
    category: 'web',
    cohort: 'primary',
    features: 'NBSP, repetição de menu e rótulos de acessibilidade',
    content: (
      'Menu\u00a0principal\nPular para o conteúdo\n' +
      web +
      'Compartilhar | Imprimir | Voltar ao início\n\n'
    ).repeat(6),
  },
  {
    id: 'transcript-short',
    category: 'transcrições',
    cohort: 'primary',
    features: 'timestamps, falas curtas',
    content:
      '[00:00:02] Ana: Podemos iniciar a revisão?\n[00:00:05] Bruno: Sim, os exemplos estão prontos.\n[00:00:09] Ana: Vamos conferir os limites e registrar as dúvidas.',
  },
  {
    id: 'transcript-long',
    category: 'transcrições',
    cohort: 'primary',
    features: '32 falas com timestamps, linhas longas',
    content: conversation,
  },
  {
    id: 'transcript-no-punctuation',
    category: 'transcrições',
    cohort: 'primary',
    features: 'fala contínua sem pontuação, timestamps preservados',
    content: conversation.replace(/[.,;:!?](?!\d)/gu, ''),
  },
  {
    id: 'unicode-mixed',
    category: 'unicode',
    cohort: 'primary',
    features: 'NFC/NFD, ZWJ, modificadores, bandeira e CRLF',
    content: (
      'Ação a\u0301gil 🙂; família 👨‍👩‍👧‍👦 e equipe 👩🏽‍💻. 🇧🇷\r\n\r\n' +
      prose[1] +
      '\u2029'
    ).repeat(12),
  },
  {
    id: 'unicode-emoji-prose',
    category: 'unicode',
    cohort: 'primary',
    features: 'emoji intercalado com prosa',
    content:
      '🧭 Orientação: mantenha a fonte literal. ✅ Conferência: compare índices e offsets. 📚 Leitura: consulte o registro completo.\n\n'.repeat(
        18,
      ),
  },
  {
    id: 'unicode-multiscript',
    category: 'unicode',
    cohort: 'primary',
    features: 'português, japonês, árabe e hindi; sem tradução',
    content:
      'Descrição em português: biblioteca e memória. 図書館の記録を確認します。 المكتبة تحفظ النص الأصلي. पुस्तकालय में पाठ सुरक्षित है।\n\n'.repeat(
        18,
      ),
  },
  {
    id: 'unpunctuated-prose',
    category: 'sem pontuação',
    cohort: 'primary',
    features: 'palavras portuguesas e espaços, sem pontuação',
    content:
      'componentes padrões documentação acessibilidade decisões reutilização evidências contexto referências '.repeat(
        45,
      ),
  },
  {
    id: 'unseparated-run',
    category: 'sem pontuação',
    cohort: 'primary',
    features: 'sequência contínua sem separadores',
    content: 'x'.repeat(4096),
  },
  {
    id: 'unseparated-technical',
    category: 'sem pontuação',
    cohort: 'primary',
    features: 'sequências técnicas e URLs sintéticas extensas',
    content: (
      'https://example.invalid/' +
      'abC903xy'.repeat(80) +
      '?pagina=2\n'
    ).repeat(6),
  },
  {
    id: 'id-atx-short',
    category: 'identificados',
    cohort: 'primary',
    features: 'registro ATX curto com atributos literais',
    content: '# ALFA-9\n\nAbertura: 09h.\n\nCódigo: FAROL.',
    strict: {
      question: 'Horário e código ALFA-9?',
      requiredLiterals: ['Abertura: 09h.', 'Código: FAROL.'],
    },
  },
  {
    id: 'id-subheadings',
    category: 'identificados',
    cohort: 'primary',
    features: 'registro compacto, subtítulos e arquivo posterior',
    content:
      '# BETA-21\n\nAbertura: 11h.\n\n## Retirada\nCódigo: PEDRA.\n\n# Arquivo\n' +
      paragraphs(
        ['Registro histórico de manutenção do espaço de leitura.'],
        12,
      ),
    strict: {
      question: 'Horário e código BETA-21?',
      requiredLiterals: ['Abertura: 11h.', 'Código: PEDRA.'],
    },
  },
  {
    id: 'id-label',
    category: 'identificados',
    cohort: 'primary',
    features: 'rótulo textual, sem hierarquia de seções',
    content:
      'Retirada NUCLEO9-204:\r\n\r\nAbertura: 08h.\r\n\r\nCódigo: VENTO.',
    strict: {
      question: 'Horário e código NUCLEO9-204?',
      requiredLiterals: ['Abertura: 08h.', 'Código: VENTO.'],
    },
  },
  {
    id: 'id-long-attributes',
    category: 'identificados',
    cohort: 'primary',
    features: 'registro maior que um bloco, atributo distante do título',
    content:
      '# DELTA-14\n\n' +
      'Contexto operacional do posto e orientações de acesso ao atendimento. '.repeat(
        7,
      ) +
      '\n\nAbertura: 14h. Código: NUVEM.',
    strict: {
      question: 'Horário e código DELTA-14?',
      requiredLiterals: ['Abertura: 14h.', 'Código: NUVEM.'],
    },
  },
  {
    id: 'id-repeated-sections',
    category: 'identificados',
    cohort: 'primary',
    features: 'mesmo ID reaparece em seção distante',
    content:
      '# EPSILON-6\n\nAbertura: 07h.\n\n# Arquivo\n' +
      'Registro de leitura e conservação do acervo. '.repeat(12) +
      '\nEPSILON-6 exige o código CHAVE.',
    strict: {
      question: 'Horário e código EPSILON-6?',
      requiredLiterals: ['Abertura: 07h.', 'código CHAVE.'],
    },
  },
  {
    id: 'id-multiple',
    category: 'identificados',
    cohort: 'primary',
    features: 'duas entidades em uma fonte, ambiguidade intencional',
    content: '# ZETA-3\n\nCódigo: LAGO.\n\n# ETA-4\n\nCódigo: PONTE.',
    strict: {
      question: 'Códigos ZETA-3 e ETA-4?',
      requiredLiterals: ['Código: LAGO.', 'Código: PONTE.'],
    },
  },
  {
    id: 'stress-capacity-64500',
    category: 'estresse',
    cohort: 'stress',
    features: 'contraexemplo anterior; não faz parte do agregado principal',
    content: ('a'.repeat(127) + '\n\n').repeat(500),
  },
  {
    id: 'stress-leading-whitespace',
    category: 'estresse',
    cohort: 'stress',
    features: 'primeira janela obrigatoriamente vazia no limite 256',
    content: ' '.repeat(256) + 'a',
  },
  {
    id: 'stress-trailing-whitespace',
    category: 'estresse',
    cohort: 'stress',
    features: 'cauda representável com redistribuição',
    content: 'a'.repeat(255) + '  ',
  },
  {
    id: 'stress-whitespace-gap',
    category: 'estresse',
    cohort: 'stress',
    features: '508 espaços internos; v1 pode recusar janela vazia',
    content: 'a' + ' '.repeat(508) + 'b',
  },
  {
    id: 'stress-emoji-expansion',
    category: 'estresse',
    cohort: 'stress',
    features: '256 grafemas com expansão E5 elevada',
    content: '👩🏽‍💻'.repeat(256),
  },
  {
    id: 'stress-single-grapheme',
    category: 'estresse',
    cohort: 'stress',
    features: 'um grafema com 1024 acentos combinantes',
    content: 'a' + '\u0301'.repeat(1024),
  },
  {
    id: 'stress-max-source',
    category: 'estresse',
    cohort: 'stress',
    features: '65536 bytes exatos, sequência contínua',
    content: 'x'.repeat(65536),
  },
  {
    id: 'stress-over-source',
    category: 'estresse',
    cohort: 'stress',
    features: '65538 bytes; acima do envelope comum do worker',
    content: 'á'.repeat(32769),
  },
];

export const SENSITIVITY_IDS = [
  'note-long',
  'markdown-table',
  'id-long-attributes',
  'stress-emoji-expansion',
  'stress-capacity-64500',
] as const;
