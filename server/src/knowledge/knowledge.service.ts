import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';

import { KnowledgeSource } from './entities/knowledge-source.entity.js';

import type {
  CreateKnowledgeSourceInput,
  KnowledgeSourceId,
  ListKnowledgeSourcesQuery,
  UpdateKnowledgeSourceInput,
} from './knowledge.schemas.js';

export type KnowledgeSourceListItem = Pick<
  KnowledgeSource,
  | 'id'
  | 'title'
  | 'sourceType'
  | 'sourceUrl'
  | 'tags'
  | 'createdAt'
  | 'updatedAt'
>;

@Injectable()
export class KnowledgeService {
  constructor(
    @InjectRepository(KnowledgeSource)
    private readonly repository: Repository<KnowledgeSource>,
  ) {}

  async create(input: CreateKnowledgeSourceInput): Promise<KnowledgeSource> {
    const knowledgeSource = this.repository.create({
      ...input,
      sourceUrl: input.sourceUrl ?? null,
    });

    return this.repository.save(knowledgeSource);
  }

  async findAll(query: ListKnowledgeSourcesQuery): Promise<{
    items: KnowledgeSourceListItem[];
    pagination: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
    };
  }> {
    const [sources, total] = await this.repository.findAndCount({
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
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });

    const items: KnowledgeSourceListItem[] = sources.map((source) => ({
      id: source.id,
      title: source.title,
      sourceType: source.sourceType,
      sourceUrl: source.sourceUrl,
      tags: source.tags,
      createdAt: source.createdAt,
      updatedAt: source.updatedAt,
    }));

    return {
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async findOne(id: KnowledgeSourceId): Promise<KnowledgeSource> {
    const source = await this.repository.findOneBy({ id });

    if (!source) {
      throw new NotFoundException(`Knowledge source "${id}" not found.`);
    }

    return source;
  }

  async update(
    id: KnowledgeSourceId,
    input: UpdateKnowledgeSourceInput,
  ): Promise<KnowledgeSource> {
    return this.repository.manager.transaction(async (manager) => {
      const transactionalRepository = manager.getRepository(KnowledgeSource);

      const source = await transactionalRepository.findOne({
        where: {
          id,
          deletedAt: IsNull(),
        },
        lock: {
          mode: 'pessimistic_write',
        },
      });

      if (!source) {
        throw new NotFoundException(`Knowledge source "${id}" not found.`);
      }

      Object.assign(source, input);

      return transactionalRepository.save(source);
    });
  }
  async remove(id: KnowledgeSourceId): Promise<void> {
    const result = await this.repository.softDelete({
      id,
      deletedAt: IsNull(),
    });

    if (!result.affected) {
      throw new NotFoundException(`Knowledge source "${id}" not found.`);
    }
  }
}
