import type { INestApplication } from '@nestjs/common';
import { vi } from 'vitest';
import { listenHttpApp } from './http-setup.js';

describe('HTTP listener scope', () => {
  it.each(['development', 'production', 'test', undefined])(
    'preserves the listener outside development (%s)',
    async (environment) => {
      const listen = vi.fn().mockResolvedValue(undefined);
      await listenHttpApp(
        { listen } as unknown as INestApplication,
        3000,
        environment,
      );
      expect(listen).toHaveBeenCalledExactlyOnceWith(
        ...(environment === 'development' ? [3000, '127.0.0.1'] : [3000]),
      );
    },
  );
});
