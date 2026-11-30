import { environmentSchema } from './env.schema.js';

import { resolve } from 'node:path';

const validEnvironment = {
  API_AUTH_TOKEN_FILE: '../secrets/jarvis_api_token.txt',
  DATABASE_HOST: '127.0.0.1',
  DATABASE_PORT: '5432',
  DATABASE_NAME: 'jarvis_core',
  DATABASE_USER: 'jarvis_app',
  DATABASE_PASSWORD_FILE: '../secrets/jarvis_app_password.txt',
};

describe('environmentSchema', () => {
  it('keeps indexing disabled by default and accepts an explicit absolute local directory', () => {
    expect(
      environmentSchema.parse(validEnvironment).KNOWLEDGE_E5_MODEL_DIRECTORY,
    ).toBeUndefined();
    const directory = resolve('synthetic-model');
    expect(
      environmentSchema.parse({
        ...validEnvironment,
        KNOWLEDGE_E5_MODEL_DIRECTORY: directory,
      }).KNOWLEDGE_E5_MODEL_DIRECTORY,
    ).toBe(directory);
  });

  it.each(['', 'relative/model', 'model\npath', '\0', 1])(
    'rejects invalid indexing model configuration %#',
    (directory) => {
      expect(() =>
        environmentSchema.parse({
          ...validEnvironment,
          KNOWLEDGE_E5_MODEL_DIRECTORY: directory,
        }),
      ).toThrow();
    },
  );
  it.each([undefined, '', ' ', 'token\nfile', 'token\0file'])(
    'rejects an absent or malformed API credential path: %j',
    (path) => {
      expect(() =>
        environmentSchema.parse({
          ...validEnvironment,
          API_AUTH_TOKEN_FILE: path,
        }),
      ).toThrow();
    },
  );

  it('should apply default values', () => {
    const result = environmentSchema.parse(validEnvironment);

    expect(result.NODE_ENV).toBe('development');
    expect(result.PORT).toBe(3000);
  });

  it('should convert a valid port to a number', () => {
    const result = environmentSchema.parse({
      ...validEnvironment,
      PORT: '4321',
    });

    expect(result.PORT).toBe(4321);
    expect(typeof result.PORT).toBe('number');
  });

  it('should convert the database port to a number', () => {
    const result = environmentSchema.parse(validEnvironment);

    expect(result.DATABASE_PORT).toBe(5432);
    expect(typeof result.DATABASE_PORT).toBe('number');
  });

  it('should reject a port outside the valid range', () => {
    expect(() =>
      environmentSchema.parse({
        ...validEnvironment,
        PORT: '70000',
      }),
    ).toThrow();
  });

  it('should reject an unsupported environment', () => {
    expect(() =>
      environmentSchema.parse({
        ...validEnvironment,
        NODE_ENV: 'staging',
      }),
    ).toThrow();
  });

  it('should reject missing database configuration', () => {
    expect(() =>
      environmentSchema.parse({
        NODE_ENV: 'test',
      }),
    ).toThrow();
  });
});
