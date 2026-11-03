import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { KnowledgeSource } from './entities/knowledge-source.entity.js';
import type {
  CreateKnowledgeSourceInput,
  ListKnowledgeSourcesQuery,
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
}
