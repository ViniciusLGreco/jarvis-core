import { Body, Controller, Get, Post, Query } from '@nestjs/common';

import { KnowledgeService } from './knowledge.service.js';

import {
  createKnowledgeSourceSchema,
  listKnowledgeSourcesQuerySchema,
} from './knowledge.schemas.js';

import type {
  CreateKnowledgeSourceInput,
  ListKnowledgeSourcesQuery,
} from './knowledge.schemas.js';

@Controller('knowledge')
export class KnowledgeController {
  constructor(private readonly knowledgeService: KnowledgeService) {}

  @Post()
  create(
    @Body({ schema: createKnowledgeSourceSchema })
    input: CreateKnowledgeSourceInput,
  ) {
    return this.knowledgeService.create(input);
  }

  @Get()
  findAll(
    @Query({ schema: listKnowledgeSourcesQuerySchema })
    query: ListKnowledgeSourcesQuery,
  ) {
    return this.knowledgeService.findAll(query);
  }
}
