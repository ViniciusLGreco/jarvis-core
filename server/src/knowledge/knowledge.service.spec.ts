import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { KnowledgeSource } from './entities/knowledge-source.entity.js';
import { KnowledgeService } from './knowledge.service.js';

import type {
  CreateKnowledgeSourceInput,
  ListKnowledgeSourcesQuery,
} from './knowledge.schemas.js';

type KnowledgeRepositoryMock = {
  create: ReturnType<typeof vi.fn>;
  save: ReturnType<typeof vi.fn>;
  findAndCount: ReturnType<typeof vi.fn>;
};

function makeKnowledgeSource(
  overrides: Partial<KnowledgeSource> = {},
): KnowledgeSource {
  const timestamp = new Date('2026-11-02T12:00:00.000Z');

  return {
    id: '0e791ac1-adc5-4bf4-853e-15d235d21d46',
    title: 'Conhecimento de teste',
    content: 'Conteúdo utilizado nos testes unitários.',
    sourceType: 'note',
    sourceUrl: null,
    tags: ['jarvis'],
    metadata: { origin: 'test' },
    createdAt: timestamp,
    updatedAt: timestamp,
    deletedAt: null,
    ...overrides,
  };
}

describe('KnowledgeService', () => {
  let service: KnowledgeService;
  let repository: KnowledgeRepositoryMock;

  beforeEach(async () => {
    repository = {
      create: vi.fn(),
      save: vi.fn(),
      findAndCount: vi.fn(),
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        KnowledgeService,
        {
          provide: getRepositoryToken(KnowledgeSource),
          useValue: repository,
        },
      ],
    }).compile();

    service = moduleRef.get<KnowledgeService>(KnowledgeService);
  });

  describe('create', () => {
    const input: CreateKnowledgeSourceInput = {
      title: 'Novo conhecimento',
      content: 'Conteúdo do conhecimento.',
      sourceType: 'note',
      tags: ['jarvis', 'teste'],
      metadata: { origin: 'test' },
    };

    it('should create and save a knowledge source', async () => {
      const source = makeKnowledgeSource();

      repository.create.mockReturnValue(source);
      repository.save.mockResolvedValue(source);

      const result = await service.create(input);

      expect(repository.create).toHaveBeenCalledWith({
        ...input,
        sourceUrl: null,
      });

      expect(repository.save).toHaveBeenCalledWith(source);
      expect(result).toBe(source);
    });

    it('should preserve a provided source URL', async () => {
      const source = makeKnowledgeSource({
        sourceUrl: 'https://example.com',
      });

      const inputWithUrl = {
        ...input,
        sourceUrl: 'https://example.com',
      };

      repository.create.mockReturnValue(source);
      repository.save.mockResolvedValue(source);

      await service.create(inputWithUrl);

      expect(repository.create).toHaveBeenCalledWith(inputWithUrl);
    });

    it('should propagate repository errors during save', async () => {
      const source = makeKnowledgeSource();

      repository.create.mockReturnValue(source);
      repository.save.mockRejectedValue(new Error('Database unavailable'));

      await expect(service.create(input)).rejects.toThrow(
        'Database unavailable',
      );
    });
  });

  describe('findAll', () => {
    const query: ListKnowledgeSourcesQuery = {
      page: 3,
      limit: 10,
    };

    it('should return paginated knowledge sources', async () => {
      const source = makeKnowledgeSource();

      repository.findAndCount.mockResolvedValue([[source], 23]);

      const result = await service.findAll(query);

      expect(repository.findAndCount).toHaveBeenCalledWith({
        select: {
          id: true,
          title: true,
          sourceType: true,
          sourceUrl: true,
          tags: true,
          createdAt: true,
          updatedAt: true,
        },
        order: {
          createdAt: 'DESC',
          id: 'DESC',
        },
        skip: 20,
        take: 10,
      });

      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toEqual({
        id: source.id,
        title: source.title,
        sourceType: source.sourceType,
        sourceUrl: source.sourceUrl,
        tags: source.tags,
        createdAt: source.createdAt,
        updatedAt: source.updatedAt,
      });

      expect(result.pagination).toEqual({
        page: 3,
        limit: 10,
        total: 23,
        totalPages: 3,
      });
    });

    it('should return zero pages when no records exist', async () => {
      repository.findAndCount.mockResolvedValue([[], 0]);

      const result = await service.findAll({
        page: 1,
        limit: 20,
      });

      expect(result.items).toEqual([]);
      expect(result.pagination.total).toBe(0);
      expect(result.pagination.totalPages).toBe(0);
    });

    it('should propagate repository errors during listing', async () => {
      repository.findAndCount.mockRejectedValue(
        new Error('Database unavailable'),
      );

      await expect(service.findAll(query)).rejects.toThrow(
        'Database unavailable',
      );
    });
  });
});
