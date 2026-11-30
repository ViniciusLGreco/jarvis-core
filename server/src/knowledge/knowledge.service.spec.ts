import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { KnowledgeSource } from './entities/knowledge-source.entity.js';
import { KnowledgeService } from './knowledge.service.js';
import { KnowledgeIndexingService } from './knowledge-indexing.service.js';

import type {
  CreateKnowledgeSourceInput,
  KnowledgeSourceId,
  ListKnowledgeSourcesQuery,
  UpdateKnowledgeSourceInput,
} from './knowledge.schemas.js';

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
  let indexing: {
    enqueue: ReturnType<typeof vi.fn>;
    cancel: ReturnType<typeof vi.fn>;
  };

  let repository: {
    create: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
    findAndCount: ReturnType<typeof vi.fn>;
    findOneBy: ReturnType<typeof vi.fn>;
    softDelete: ReturnType<typeof vi.fn>;
    manager: {
      transaction: ReturnType<typeof vi.fn>;
    };
  };

  let transactionalRepository: {
    findOne: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    indexing = { enqueue: vi.fn(), cancel: vi.fn() };
    transactionalRepository = {
      findOne: vi.fn(),
      save: vi.fn(),
    };

    const transactionManager = {
      getRepository: vi.fn(() => transactionalRepository),
    };

    repository = {
      create: vi.fn(),
      save: vi.fn(),
      findAndCount: vi.fn(),
      findOneBy: vi.fn(),
      softDelete: vi.fn(),
      manager: {
        transaction: vi.fn(
          async (
            callback: (manager: typeof transactionManager) => Promise<unknown>,
          ) => callback(transactionManager),
        ),
      },
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        KnowledgeService,
        { provide: KnowledgeIndexingService, useValue: indexing },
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
      expect(indexing.enqueue).toHaveBeenCalledWith(source);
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
      repository.create.mockReturnValue(makeKnowledgeSource());

      repository.save.mockRejectedValue(new Error('Database unavailable'));

      await expect(service.create(input)).rejects.toThrow(
        'Database unavailable',
      );
      expect(indexing.enqueue).not.toHaveBeenCalled();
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

  describe('findOne', () => {
    const id: KnowledgeSourceId = '0e791ac1-adc5-4bf4-853e-15d235d21d46';

    it('should return an existing knowledge source', async () => {
      const source = makeKnowledgeSource();

      repository.findOneBy.mockResolvedValue(source);

      const result = await service.findOne(id);

      expect(repository.findOneBy).toHaveBeenCalledWith({ id });
      expect(result).toBe(source);
    });

    it('should throw NotFoundException when the source does not exist', async () => {
      repository.findOneBy.mockResolvedValue(null);

      await expect(service.findOne(id)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('update', () => {
    const id: KnowledgeSourceId = '0e791ac1-adc5-4bf4-853e-15d235d21d46';

    it('enqueues only after a successful transaction commit', async () => {
      const source = makeKnowledgeSource();
      transactionalRepository.findOne.mockResolvedValue(source);
      transactionalRepository.save.mockResolvedValue(source);
      repository.manager.transaction.mockImplementationOnce(
        async (callback) => {
          const result = await callback({
            getRepository: () => transactionalRepository,
          });
          expect(indexing.enqueue).not.toHaveBeenCalled();
          return result;
        },
      );
      await service.update(id, { content: 'Conteúdo novo.' });
      expect(indexing.enqueue).toHaveBeenCalledWith(source);
    });

    it('does not enqueue if commit fails after save', async () => {
      const source = makeKnowledgeSource();
      transactionalRepository.findOne.mockResolvedValue(source);
      transactionalRepository.save.mockResolvedValue(source);
      repository.manager.transaction.mockImplementationOnce(
        async (callback) => {
          await callback({ getRepository: () => transactionalRepository });
          throw new Error('Synthetic commit failure');
        },
      );
      await expect(service.update(id, { content: 'Novo.' })).rejects.toThrow(
        'Synthetic commit failure',
      );
      expect(indexing.enqueue).not.toHaveBeenCalled();
    });

    it('does not save/invalidate an identical PATCH, while allowing an indexing retry event', async () => {
      const source = makeKnowledgeSource();
      transactionalRepository.findOne.mockResolvedValue(source);
      expect(
        await service.update(id, {
          content: source.content,
          metadata: { ...source.metadata },
          tags: [...source.tags],
        }),
      ).toBe(source);
      expect(transactionalRepository.save).not.toHaveBeenCalled();
      expect(indexing.enqueue).toHaveBeenCalledWith(source);
    });

    it('should update a source inside a transaction', async () => {
      const source = makeKnowledgeSource();

      const input: UpdateKnowledgeSourceInput = {
        title: 'Título atualizado',
        metadata: { origin: 'updated-test' },
      };

      transactionalRepository.findOne.mockResolvedValue(source);
      transactionalRepository.save.mockImplementation(async (entity) => entity);

      const result = await service.update(id, input);

      expect(repository.manager.transaction).toHaveBeenCalledOnce();

      expect(transactionalRepository.findOne).toHaveBeenCalledWith({
        where: {
          id,
          deletedAt: expect.anything(),
        },
        lock: {
          mode: 'pessimistic_write',
        },
      });

      expect(source.title).toBe('Título atualizado');
      expect(source.metadata).toEqual({
        origin: 'updated-test',
      });

      expect(transactionalRepository.save).toHaveBeenCalledWith(source);
      expect(result).toBe(source);
    });

    it('should throw NotFoundException when the source is inactive or missing', async () => {
      transactionalRepository.findOne.mockResolvedValue(null);

      await expect(
        service.update(id, { title: 'Novo título' }),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(transactionalRepository.save).not.toHaveBeenCalled();
    });

    it('should propagate transaction errors', async () => {
      transactionalRepository.findOne.mockRejectedValue(
        new Error('Database unavailable'),
      );

      await expect(
        service.update(id, { title: 'Novo título' }),
      ).rejects.toThrow('Database unavailable');
    });
  });

  describe('remove', () => {
    const id: KnowledgeSourceId = '0e791ac1-adc5-4bf4-853e-15d235d21d46';

    it('should logically delete an existing source', async () => {
      repository.softDelete.mockResolvedValue({
        affected: 1,
      });

      await expect(service.remove(id)).resolves.toBeUndefined();
      expect(indexing.cancel).toHaveBeenCalledWith(id);

      expect(repository.softDelete).toHaveBeenCalledWith({
        id,
        deletedAt: expect.anything(),
      });
    });

    it('should throw NotFoundException when the source does not exist or is already deleted', async () => {
      repository.softDelete.mockResolvedValue({
        affected: 0,
      });

      await expect(service.remove(id)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(indexing.cancel).not.toHaveBeenCalled();
    });
  });
});
