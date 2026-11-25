import {
  AbstractLogger,
  DataSource,
  type DataSourceOptions,
  type LogLevel,
} from 'typeorm';
import { Logger } from '@nestjs/common';

// Only fixed diagnostic codes may cross the database logging boundary.
const diagnosticCodes = new Set([
  '08001',
  '08006',
  '22001',
  '22P02',
  '23502',
  '23503',
  '23505',
  '23514',
  '28P01',
  '3D000',
  '40001',
  '40P01',
  '42501',
  '42703',
  '42P01',
  '53300',
  '57P01',
  '57014',
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
]);

export function databaseFailureSummary(error: unknown): string {
  const code =
    error !== null && typeof error === 'object' && 'code' in error
      ? error.code
      : undefined;
  return typeof code === 'string' && diagnosticCodes.has(code)
    ? `Database operation failed (code=${code}).`
    : 'Database operation failed (code=UNKNOWN).';
}

/** Never format SQL, parameters, driver messages, stacks or connection objects. */
export class SafeTypeOrmLogger extends AbstractLogger {
  private readonly logger = new Logger('TypeORM');

  override logQueryError(error: string | Error): void {
    if (this.isLogEnabledFor('query-error')) {
      this.logger.error(databaseFailureSummary(error));
    }
  }

  protected override writeLog(level: LogLevel): void {
    // AbstractLogger still controls enabled levels. Payloads are deliberately ignored.
    if (level === 'warn')
      this.logger.warn('Database warning (details redacted).');
    else if (level === 'error')
      this.logger.error('Database error (details redacted).');
    else this.logger.log('Database event (details redacted).');
  }
}

/** Sanitize before Nest's connection retry handler logs the thrown stack. */
export async function initializeRuntimeDataSource(
  options?: DataSourceOptions,
): Promise<DataSource> {
  try {
    if (!options) throw new Error('Missing database options.');
    return await new DataSource(options).initialize();
  } catch (error) {
    throw new Error(databaseFailureSummary(error));
  }
}
