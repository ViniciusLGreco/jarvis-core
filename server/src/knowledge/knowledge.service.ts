import {
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { isDeepStrictEqual } from 'node:util';
import { IsNull, Repository } from 'typeorm';

import { KnowledgeSource } from './entities/knowledge-source.entity.js';
import { KnowledgeIndexingService } from './knowledge-indexing.service.js';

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
    @Optional()
    @Inject(KnowledgeIndexingService)
    private readonly indexing?: Pick<
      KnowledgeIndexingService,
      'enqueue' | 'cancel'
    >,
  ) {}

  async create(input: CreateKnowledgeSourceInput): Promise<KnowledgeSource> {
    const knowledgeSource = this.repository.create({
      ...input,
      sourceUrl: input.sourceUrl ?? null,
    });

    const saved = await this.repository.save(knowledgeSource);
    this.indexing?.enqueue(saved);
    return saved;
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
    const options = {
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
      } as const,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    };
    let result: [KnowledgeSource[], number];
    if (query.q || query.sourceType) {
      const builder = this.repository
        .createQueryBuilder('source')
        .select(Object.keys(options.select).map((field) => `source.${field}`))
        .where('source.deletedAt IS NULL')
        .orderBy('source.createdAt', 'DESC')
        .addOrderBy('source.id', 'DESC')
        .skip(options.skip)
        .take(options.take);
      if (query.q) {
        builder.andWhere(
          "pg_catalog.to_tsvector('pg_catalog.simple'::pg_catalog.regconfig, coalesce(source.title, '') || ' ' || coalesce(source.content, '')) @@ pg_catalog.plainto_tsquery('pg_catalog.simple'::pg_catalog.regconfig, :q)",
          { q: query.q },
        );
      }
      if (query.sourceType) {
        builder.andWhere('source.sourceType = :sourceType', {
          sourceType: query.sourceType,
        });
      }
      result = await builder.getManyAndCount();
    } else {
      result = await this.repository.findAndCount(options);
    }
    const [sources, total] = result;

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
    const saved = await this.repository.manager.transaction(async (manager) => {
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

      // Do not advance revisions or invalidate generations for an identical PATCH.
      if (
        Object.entries(input).every(([key, value]) =>
          isDeepStrictEqual(source[key as keyof KnowledgeSource], value),
        )
      )
        return source;
      Object.assign(source, input);

      return transactionalRepository.save(source);
    });
    this.indexing?.enqueue(saved);
    return saved;
  }
  async remove(id: KnowledgeSourceId): Promise<void> {
    const result = await this.repository.softDelete({
      id,
      deletedAt: IsNull(),
    });

    if (!result.affected) {
      throw new NotFoundException(`Knowledge source "${id}" not found.`);
    }
    this.indexing?.cancel(id);
  }
}
