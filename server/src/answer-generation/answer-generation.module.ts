import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { KnowledgeModule } from '../knowledge/knowledge.module.js';
import { KnowledgeRetrievalService } from '../knowledge/knowledge-retrieval.service.js';
import { ChatController } from './chat.controller.js';
import { RagAnswerService } from './rag-answer.service.js';

/** Explicit server opt-in; construction does no I/O or model loading. */
export function createChatRag(
  config: ConfigService,
  retrieval: KnowledgeRetrievalService,
): RagAnswerService | null {
  const model = config.get<string>('CHAT_OLLAMA_MODEL');
  if (config.get<string>('KNOWLEDGE_E5_MODEL_DIRECTORY') === undefined)
    return null;
  return new RagAnswerService(retrieval, {
    ...(model === undefined
      ? {}
      : {
          ollama: {
            host: '127.0.0.1',
            port: 11434,
            model,
            contextWindowTokens: 2048,
            maxPromptBytes: 4096,
            maxOutputTokens: 256,
          },
        }),
    maxContextBytes: 2048,
    minSimilarity: 0.7,
  });
}

@Module({
  imports: [KnowledgeModule],
  controllers: [ChatController],
  providers: [
    {
      provide: RagAnswerService,
      inject: [ConfigService, KnowledgeRetrievalService],
      useFactory: createChatRag,
    },
  ],
})
export class AnswerGenerationModule {}
