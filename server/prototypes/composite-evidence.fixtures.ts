import { chunkKnowledgeText } from '../src/knowledge/text-chunker.js';
import { compositeHash, type CompositeSnapshot } from './composite-evidence.js';

// Entirely synthetic. Explicit terminators are part of this prototype's grammar.
export const COMPOSITE_FIXTURES = {
  azul:
    '## AZUL-17\nDescricao: ' +
    'Registro sintético. '.repeat(12) +
    '\nAbertura: 14h\nCodigo: NUVEM\n<!-- /record -->\n',
  verde: '## VERDE-23\nResponsavel: Joana\nCodigo: FOLHA\n<!-- /record -->\n',
  unicode:
    '# Catálogo sintético\r\n## AZUL-17\r\nObservacao: Ação cafe\u0301 👩🏽‍💻 🇧🇷\r\nCodigo: CÉU\r\n<!-- /record -->\r\n',
  repeated:
    '## AZUL-17\nCodigo: UM\n<!-- /record -->\n## AZUL-17\nCodigo: DOIS\n<!-- /record -->\n',
  incomplete: '## AZUL-17\nCodigo: NUVEM\n',
  outside: '## AZUL-17\nAbertura: 14h\n<!-- /record -->\nCodigo: FORA\n',
};

export function compositeFixture(content: string, size = 60, overlap = 0) {
  const snapshot: CompositeSnapshot = {
    knowledgeSourceId: '10000000-0000-4000-8000-000000000001',
    generationId: '20000000-0000-4000-8000-000000000001',
    sourceRevision: 'synthetic-revision-1',
    sourceHash: compositeHash(content),
    chunkingVersion: 'grapheme-window-v1',
    content,
  };
  const catalog = chunkKnowledgeText(
    { knowledgeSourceId: snapshot.knowledgeSourceId, content },
    { maxChunkSize: size, overlap },
  ).map(({ text, ...reference }) => ({
    reference: { ...reference, generationId: snapshot.generationId },
    text,
  }));
  const { content: _content, ...identity } = snapshot;
  return { snapshot, catalog, current: { ...identity, published: true } };
}
