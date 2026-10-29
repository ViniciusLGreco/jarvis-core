import { environmentSchema } from './env.schema.js';

describe('environmentSchema', () => {
  it('should apply default values', () => {
    const result = environmentSchema.parse({});

    expect(result.NODE_ENV).toBe('development');
    expect(result.PORT).toBe(3000);
  });

  it('should convert a valid port to a number', () => {
    const result = environmentSchema.parse({
      PORT: '4321',
    });

    expect(result.PORT).toBe(4321);
    expect(typeof result.PORT).toBe('number');
  });

  it('should reject a port outside the valid range', () => {
    expect(() =>
      environmentSchema.parse({
        PORT: '70000',
      }),
    ).toThrow();
  });

  it('should reject an unsupported environment', () => {
    expect(() =>
      environmentSchema.parse({
        NODE_ENV: 'staging',
      }),
    ).toThrow();
  });
});
