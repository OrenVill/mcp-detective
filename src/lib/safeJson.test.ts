import { describe, expect, it } from 'vitest';
import { isDangerousObjectKey, stripDangerousKeys } from './safeJson';

describe('safeJson', () => {
  it('recognizes prototype pollution keys', () => {
    expect(isDangerousObjectKey('__proto__')).toBe(true);
    expect(isDangerousObjectKey('constructor')).toBe(true);
    expect(isDangerousObjectKey('prototype')).toBe(true);
    expect(isDangerousObjectKey('name')).toBe(false);
  });

  it('strips dangerous keys from nested objects', () => {
    expect(
      stripDangerousKeys({
        name: 'ok',
        __proto__: { polluted: true },
        nested: { constructor: { x: 1 }, keep: 2 },
      }),
    ).toEqual({ name: 'ok', nested: { keep: 2 } });
  });
});