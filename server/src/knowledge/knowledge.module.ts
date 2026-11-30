import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { KnowledgeSource } from './entities/knowledge-source.entity.js';
import { KnowledgeController } from './knowledge.controller.js';
import { KnowledgeService } from './knowledge.service.js';
import { KnowledgeEmbeddingsService } from './knowledge-embeddings.service.js';
import { KnowledgeSemanticSearchService } from './knowledge-semantic-search.service.js';
import { KnowledgeRetrievalService } from './knowledge-retrieval.service.js';
import { KnowledgeIndexingService } from './knowledge-indexing.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([KnowledgeSource])],
  controllers: [KnowledgeController],
  providers: [
    KnowledgeService,
    KnowledgeEmbeddingsService,
    KnowledgeSemanticSearchService,
    KnowledgeRetrievalService,
    KnowledgeIndexingService,
  ],
  exports: [
    KnowledgeService,
    KnowledgeEmbeddingsService,
    KnowledgeSemanticSearchService,
    KnowledgeRetrievalService,
    KnowledgeIndexingService,
  ],
})
export class KnowledgeModule {}
