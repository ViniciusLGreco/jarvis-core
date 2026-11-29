import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { KnowledgeSource } from './entities/knowledge-source.entity.js';
import { KnowledgeController } from './knowledge.controller.js';
import { KnowledgeService } from './knowledge.service.js';
import { KnowledgeEmbeddingsService } from './knowledge-embeddings.service.js';
import { KnowledgeSemanticSearchService } from './knowledge-semantic-search.service.js';
import { KnowledgeRetrievalService } from './knowledge-retrieval.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([KnowledgeSource])],
  controllers: [KnowledgeController],
  providers: [
    KnowledgeService,
    KnowledgeEmbeddingsService,
    KnowledgeSemanticSearchService,
    KnowledgeRetrievalService,
  ],
  exports: [
    KnowledgeService,
    KnowledgeEmbeddingsService,
    KnowledgeSemanticSearchService,
    KnowledgeRetrievalService,
  ],
})
export class KnowledgeModule {}
