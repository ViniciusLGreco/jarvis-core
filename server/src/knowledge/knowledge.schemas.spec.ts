import {
  createKnowledgeSourceSchema,
  knowledgeSourceIdSchema,
  listKnowledgeSourcesQuerySchema,
  updateKnowledgeSourceSchema,
} from './knowledge.schemas.js';

describe('createKnowledgeSourceSchema', () => {
  const validInput = {
    title: 'Meu primeiro conhecimento',
    content: 'Conteúdo de exemplo para o Jarvis Core.',
    sourceType: 'note',
    sourceUrl: 'https://example.com',
    tags: ['teste', 'jarvis'],
    metadata: {
      origin: 'test',
    },
  };

  it('should accept valid knowledge source data', () => {
    const result = createKnowledgeSourceSchema.safeParse(validInput);

    expect(result.success).toBe(true);
  });

  it('should trim the title and tags', () => {
    const result = createKnowledgeSourceSchema.parse({
      ...validInput,
      title: '  Conhecimento  ',
      tags: ['  tecnologia  '],
    });

    expect(result.title).toBe('Conhecimento');
    expect(result.tags).toEqual(['tecnologia']);
  });

  it('should reject an empty title', () => {
    const result = createKnowledgeSourceSchema.safeParse({
      ...validInput,
      title: '   ',
    });

    expect(result.success).toBe(false);
  });

  it('should reject empty content', () => {
    const result = createKnowledgeSourceSchema.safeParse({
      ...validInput,
      content: '   ',
    });

    expect(result.success).toBe(false);
  });

  it('should reject unsupported source types', () => {
    const result = createKnowledgeSourceSchema.safeParse({
      ...validInput,
      sourceType: 'audio',
    });

    expect(result.success).toBe(false);
  });

  it('should reject URLs that do not use HTTP or HTTPS', () => {
    const result = createKnowledgeSourceSchema.safeParse({
      ...validInput,
      sourceUrl: 'ftp://example.com/file',
    });

    expect(result.success).toBe(false);
  });

  it('should reject more than 20 tags', () => {
    const result = createKnowledgeSourceSchema.safeParse({
      ...validInput,
      tags: Array.from({ length: 21 }, (_, index) => `tag-${index}`),
    });

    expect(result.success).toBe(false);
  });

  it('should reject empty tags', () => {
    const result = createKnowledgeSourceSchema.safeParse({
      ...validInput,
      tags: ['valid', '   '],
    });

    expect(result.success).toBe(false);
  });

  it('should reject unexpected properties', () => {
    const result = createKnowledgeSourceSchema.safeParse({
      ...validInput,
      unexpectedField: 'not allowed',
    });

    expect(result.success).toBe(false);
  });

  it('should apply default values for tags and metadata', () => {
    const result = createKnowledgeSourceSchema.parse({
      title: 'Conhecimento padrão',
      content: 'Conteúdo válido.',
      sourceType: 'note',
    });

    expect(result.tags).toEqual([]);
    expect(result.metadata).toEqual({});
  });
});

describe('listKnowledgeSourcesQuerySchema', () => {
  it('normalizes optional search and type filters without changing pagination defaults', () => {
    expect(
      listKnowledgeSourcesQuerySchema.parse({
        q: '  memória pessoal  ',
        sourceType: 'note',
      }),
    ).toEqual({ page: 1, limit: 20, q: 'memória pessoal', sourceType: 'note' });
    expect(
      listKnowledgeSourcesQuerySchema.parse({ q: '   ' }).q,
    ).toBeUndefined();
  });

  it.each(['note', 'web_page', 'document', 'meeting'])(
    'accepts sourceType %s',
    (sourceType) => {
      expect(
        listKnowledgeSourcesQuerySchema.parse({ sourceType }).sourceType,
      ).toBe(sourceType);
    },
  );

  it.each([
    { q: 'x'.repeat(201) },
    { q: 'line\nnext' },
    { q: 'nul\0character' },
    { q: '\t' },
    { q: 123 },
    { q: ['a', 'b'] },
    { sourceType: 'unknown' },
    { sourceType: '' },
    { sourceType: ['note', 'document'] },
  ])('rejects invalid search filters %j', (query) => {
    expect(listKnowledgeSourcesQuerySchema.safeParse(query).success).toBe(
      false,
    );
  });

  it('accepts punctuation as bounded plain search text, not tsquery syntax', () => {
    const q = "café & memória | ' OR 1=1; -- %_\\";
    expect(listKnowledgeSourcesQuerySchema.parse({ q }).q).toBe(q);
    expect(
      listKnowledgeSourcesQuerySchema.parse({ q: 'x'.repeat(200) }).q,
    ).toHaveLength(200);
  });

  it('should apply default pagination values', () => {
    const result = listKnowledgeSourcesQuerySchema.parse({});

    expect(result).toEqual({
      page: 1,
      limit: 20,
    });
  });

  it('should convert query strings into numbers', () => {
    const result = listKnowledgeSourcesQuerySchema.parse({
      page: '2',
      limit: '10',
    });

    expect(result).toEqual({
      page: 2,
      limit: 10,
    });
  });

  it('should reject a page smaller than 1', () => {
    const result = listKnowledgeSourcesQuerySchema.safeParse({
      page: '0',
    });

    expect(result.success).toBe(false);
  });

  it('should reject limits greater than 100', () => {
    const result = listKnowledgeSourcesQuerySchema.safeParse({
      limit: '101',
    });

    expect(result.success).toBe(false);
  });

  it('should reject unknown query parameters', () => {
    const result = listKnowledgeSourcesQuerySchema.safeParse({
      page: '1',
      unexpected: 'value',
    });

    expect(result.success).toBe(false);
  });
});
describe('updateKnowledgeSourceSchema', () => {
  it('should accept a partial update', () => {
    const result = updateKnowledgeSourceSchema.safeParse({
      title: 'Novo título',
    });

    expect(result.success).toBe(true);
  });

  it('should reject an empty update', () => {
    const result = updateKnowledgeSourceSchema.safeParse({});

    expect(result.success).toBe(false);
  });

  it('should allow clearing the source URL with null', () => {
    const result = updateKnowledgeSourceSchema.safeParse({
      sourceUrl: null,
    });

    expect(result.success).toBe(true);
  });

  it('should reject invalid URLs', () => {
    const result = updateKnowledgeSourceSchema.safeParse({
      sourceUrl: 'ftp://example.com',
    });

    expect(result.success).toBe(false);
  });

  it('should trim updated titles', () => {
    const result = updateKnowledgeSourceSchema.parse({
      title: '  Novo título  ',
    });

    expect(result.title).toBe('Novo título');
  });

  it('should reject unexpected properties', () => {
    const result = updateKnowledgeSourceSchema.safeParse({
      title: 'Novo título',
      unexpectedField: true,
    });

    expect(result.success).toBe(false);
  });

  it('should reject content containing only whitespace', () => {
    const result = updateKnowledgeSourceSchema.safeParse({
      content: '   ',
    });

    expect(result.success).toBe(false);
  });
});

describe('knowledgeSourceIdSchema', () => {
  it('should accept a valid UUID', () => {
    const result = knowledgeSourceIdSchema.safeParse(
      '0e791ac1-adc5-4bf4-853e-15d235d21d46',
    );

    expect(result.success).toBe(true);
  });

  it('should reject an invalid UUID', () => {
    const result = knowledgeSourceIdSchema.safeParse('123-invalid-id');

    expect(result.success).toBe(false);
  });
});
