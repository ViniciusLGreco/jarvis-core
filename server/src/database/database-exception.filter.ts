import { Catch, type ArgumentsHost } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { TypeORMError } from 'typeorm';
import { databaseFailureSummary } from './database-diagnostics.js';

@Catch(TypeORMError)
export class DatabaseExceptionFilter extends BaseExceptionFilter {
  override catch(exception: TypeORMError, host: ArgumentsHost): void {
    // Keep Nest's generic HTTP 500 and error logging, without forwarding the raw error.
    super.catch(new Error(databaseFailureSummary(exception)), host);
  }
}
