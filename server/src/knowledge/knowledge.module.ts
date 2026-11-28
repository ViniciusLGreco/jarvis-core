import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { KnowledgeSource } from './entities/knowledge-source.entity.js';
import { KnowledgeController } from './knowledge.controller.js';
import { KnowledgeService } from './knowledge.service.js';
import { KnowledgeEmbeddingsService } from './knowledge-embeddings.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([KnowledgeSource])],
  controllers: [KnowledgeController],
  providers: [KnowledgeService, KnowledgeEmbeddingsService],
  exports: [KnowledgeService, KnowledgeEmbeddingsService],
})
export class KnowledgeModule {}
