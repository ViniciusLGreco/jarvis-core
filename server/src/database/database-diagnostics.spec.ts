import { Logger } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import {
  AdvancedConsoleLogger,
  DataSource,
  QueryFailedError,
  type Logger as OrmLogger,
} from 'typeorm';
import { inspect } from 'node:util';
import { vi } from 'vitest';
import { createRuntimeDatabaseOptions } from './database-options.js';
import {
  databaseFailureSummary,
  initializeRuntimeDataSource,
  SafeTypeOrmLogger,
} from './database-diagnostics.js';

const privateValue = 'SYNTHETIC_PRIVATE_VALUE';
const query = `SELECT '${privateValue}' WHERE title = $1`;
const parameters = [privateValue, { metadata: privateValue }];
function driverError(code: unknown = '23505') {
  return Object.assign(new Error(privateValue), {
    code,
    detail: privateValue,
    hint: privateValue,
    constraint: privateValue,
    connection: { password: privateValue },
    cause: new Error(privateValue),
  });
}

describe('database diagnostics without database or credential access', () => {
  afterEach(() => vi.restoreAllMocks());

  it('reproduces parameter and message disclosure in the installed default TypeORM logger', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const logger: OrmLogger = new AdvancedConsoleLogger(['error']);
    logger.logQueryError(driverError(), query, parameters);
    const output = inspect(log.mock.calls);
    expect(output).toContain('PARAMETERS');
    expect(output).toContain(privateValue);
  });

  it('reproduces raw QueryFailedError logging in the installed Nest exception handler', () => {
    const log = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    const failure = new QueryFailedError(query, parameters, driverError());
    const response = {};
    new BaseExceptionFilter({
      isHeadersSent: () => false,
      reply: vi.fn(),
    } as never).handleUnknownError(
      failure,
      {
        getArgByIndex: () => response,
      } as never,
      { isHeadersSent: () => false, reply: vi.fn() } as never,
    );
    expect(log).toHaveBeenCalledWith(failure);
    expect(inspect(log.mock.calls, { depth: 10 })).toContain(privateValue);
  });

  it.each(['23505', '23514', '42501', '28P01', 'ECONNREFUSED', 'ETIMEDOUT'])(
    'preserves the safe diagnostic code %s',
    (code) => {
      expect(databaseFailureSummary(driverError(code))).toBe(
        `Database operation failed (code=${code}).`,
      );
    },
  );

  it.each([undefined, null, privateValue, '23505\n' + privateValue, {}, 23505])(
    'never forwards unrecognized code %j',
    (code) => {
      expect(databaseFailureSummary({ code })).toBe(
        'Database operation failed (code=UNKNOWN).',
      );
    },
  );

  it.each(['development', 'production', 'test', undefined])(
    'wires safe logging into the real runtime options (%s)',
    (nodeEnv) => {
      const error = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => {});
      const options = createRuntimeDatabaseOptions(
        {
          host: 'unit.invalid',
          port: 5432,
          username: 'unit',
          database: 'unit',
          nodeEnv,
        },
        privateValue,
      );
      if (options.type !== 'postgres')
        throw new Error('Expected PostgreSQL options.');
      const source = new DataSource({ ...options, type: 'postgres' }); // No initialize/connect.
      source.logger.logQueryError(driverError(), query, parameters);
      expect(error).toHaveBeenCalledExactlyOnceWith(
        'Database operation failed (code=23505).',
      );
      expect(inspect(error.mock.calls, { depth: 10 })).not.toContain(
        privateValue,
      );
    },
  );

  it('keeps warnings in development without formatting arbitrary payloads', () => {
    const warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => {});
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    const error = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    const logger: OrmLogger = new SafeTypeOrmLogger(['error', 'warn']);
    const poison = {
      toString: () => {
        throw new Error('Must not format payload');
      },
    };
    logger.log('warn', poison);
    logger.logQuery(query, parameters);
    logger.logQuerySlow(1000, query, parameters);
    logger.logSchemaBuild(privateValue);
    logger.logMigration(privateValue);
    logger.logQueryError(privateValue, query, parameters);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(error).toHaveBeenCalledExactlyOnceWith(
      'Database operation failed (code=UNKNOWN).',
    );
    expect(
      inspect([warn.mock.calls, log.mock.calls, error.mock.calls], {
        depth: 10,
      }),
    ).not.toContain(privateValue);
  });

  it('preserves disabled E2E query/error logging and production warning levels', () => {
    const error = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    const warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => {});
    const e2e: OrmLogger = new SafeTypeOrmLogger(false);
    e2e.logQueryError(driverError(), query, parameters);
    e2e.log('warn', privateValue);
    const production: OrmLogger = new SafeTypeOrmLogger(['error']);
    production.log('warn', privateValue);
    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('returns the initialized datasource without changing connection options', async () => {
    const initialize = vi
      .spyOn(DataSource.prototype, 'initialize')
      .mockImplementation(function (this: DataSource) {
        Object.assign(this, { isInitialized: true });
        return Promise.resolve(this);
      });
    const source = await initializeRuntimeDataSource({
      type: 'postgres',
      password: privateValue,
    });
    expect(source.isInitialized).toBe(true);
    expect(source.options).toMatchObject({
      type: 'postgres',
      password: privateValue,
    });
    expect(initialize).toHaveBeenCalledOnce();
  });

  it.each(['28P01', 'ECONNREFUSED', privateValue])(
    'sanitizes initialization failures before retry and bootstrap logs (%s)',
    async (code) => {
      vi.spyOn(DataSource.prototype, 'initialize').mockRejectedValue(
        driverError(code),
      );
      const error = await initializeRuntimeDataSource({
        type: 'postgres',
      }).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(Error);
      expect(inspect(error, { depth: 10 })).not.toContain(privateValue);
      expect(error).not.toHaveProperty('cause');
      expect(error).toHaveProperty('message', databaseFailureSummary({ code }));
    },
  );
});
