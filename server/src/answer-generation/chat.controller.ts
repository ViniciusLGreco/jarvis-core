import {
  Body,
  Controller,
  HttpCode,
  HttpException,
  Inject,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { chatAnswerSchema, chatQuestionSchema } from './chat-http.contract.js';
import { RagAnswerError, RagAnswerService } from './rag-answer.service.js';

@Controller('chat')
export class ChatController {
  constructor(
    @Inject(RagAnswerService) private readonly rag: RagAnswerService | null,
  ) {}

  @Post('answers')
  @HttpCode(200)
  async answer(
    @Body() body: unknown,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const input = chatQuestionSchema.safeParse(body);
    if (!input.success)
      throw new HttpException({ error: 'CHAT_INVALID_QUESTION' }, 400);
    if (!this.rag) throw new HttpException({ error: 'CHAT_UNAVAILABLE' }, 503);
    const controller = new AbortController();
    const abort = () => controller.abort();
    const disconnected = () => {
      if (!response.writableEnded) abort();
    };
    request.once('aborted', abort);
    response.once('close', disconnected);
    if (request.aborted || response.destroyed) abort();
    try {
      const result = await this.rag.answer(input.data.question, {
        ...(input.data.mode === undefined ? {} : { mode: input.data.mode }),
        limit: 5,
        timeoutMs: 60_000,
        signal: controller.signal,
        settings: { temperature: 0, maxOutputTokens: 256 },
      });
      if (
        input.data.mode !== undefined &&
        !(input.data.mode === 'semantic' && result.status === 'evidence') &&
        result.status !== 'extractive' &&
        result.status !== 'abstained'
      )
        throw new Error('INVALID_CHAT_RESULT');
      const publicResult = chatAnswerSchema.safeParse(
        result.status === 'extractive' || result.status === 'evidence'
          ? {
              status: result.status,
              support: result.support,
              evidence: result.evidence,
              consistency: result.consistency,
              ...(result.status === 'evidence'
                ? { selection: result.selection }
                : {}),
            }
          : result.status === 'abstained'
            ? {
                status: result.status,
                support: result.support,
                reason: result.reason,
              }
            : result.status === 'no_evidence'
              ? { status: result.status, references: result.references }
              : {
                  status: result.status,
                  text: result.text,
                  completion: result.completion,
                  ...(result.usage === undefined
                    ? {}
                    : { usage: result.usage }),
                  references: result.references,
                },
      );
      if (!publicResult.success) throw new Error('INVALID_CHAT_RESULT');
      return publicResult.data;
    } catch (error) {
      if (error instanceof RagAnswerError) {
        if (error.code === 'TIMEOUT')
          throw new HttpException({ error: 'CHAT_TIMEOUT' }, 504);
        if (error.code === 'ABORTED')
          throw new HttpException({ error: 'CHAT_CANCELLED' }, 409);
        if (error.code === 'BUSY')
          throw new HttpException({ error: 'CHAT_BUSY' }, 429);
        if (
          error.code === 'CLOSED' ||
          error.code === 'DRAIN_FAILED' ||
          error.code === 'UNAVAILABLE'
        )
          throw new HttpException({ error: 'CHAT_UNAVAILABLE' }, 503);
      }
      // No cause, raw exception, response text, model or configuration is logged.
      throw new HttpException({ error: 'CHAT_FAILED' }, 502);
    } finally {
      request.off('aborted', abort);
      response.off('close', disconnected);
    }
  }
}
