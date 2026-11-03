import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';

import { KnowledgeService } from './knowledge.service.js';

import {
  createKnowledgeSourceSchema,
  knowledgeSourceIdSchema,
  listKnowledgeSourcesQuerySchema,
  updateKnowledgeSourceSchema,
} from './knowledge.schemas.js';

import type {
  CreateKnowledgeSourceInput,
  KnowledgeSourceId,
  ListKnowledgeSourcesQuery,
  UpdateKnowledgeSourceInput,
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

  @Get(':id')
  findOne(
    @Param('id', { schema: knowledgeSourceIdSchema })
    id: KnowledgeSourceId,
  ) {
    return this.knowledgeService.findOne(id);
  }

  @Patch(':id')
  update(
    @Param('id', { schema: knowledgeSourceIdSchema })
    id: KnowledgeSourceId,

    @Body({ schema: updateKnowledgeSourceSchema })
    input: UpdateKnowledgeSourceInput,
  ) {
    return this.knowledgeService.update(id, input);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Param('id', { schema: knowledgeSourceIdSchema })
    id: KnowledgeSourceId,
  ): Promise<void> {
    await this.knowledgeService.remove(id);
  }
}
