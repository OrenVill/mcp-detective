import { describe, expect, test } from 'vitest';
import { isSensitiveArgKey, redactSensitiveValue, scrubTextSecrets } from './sensitiveRedaction';

describe('sensitiveRedaction', () => {
  test('redacts sensitive keys and preserves safe fields', () => {
    expect(
      redactSensitiveValue({
        Authorization: 'Bearer secret-token',
        apiKey: 'ghp_abc123xyz',
        safe: 'visible',
        nested: { access_token: 'tok' },
      }),
    ).toEqual({
      Authorization: '[REDACTED]',
      apiKey: '[REDACTED]',
      safe: 'visible',
      nested: { access_token: '[REDACTED]' },
    });
  });

  test('does not redact keywords or monkey keys', () => {
    expect(isSensitiveArgKey('keywords')).toBe(false);
    expect(isSensitiveArgKey('monkey')).toBe(false);
    expect(redactSensitiveValue({ keywords: ['a'], monkey: 'business' })).toEqual({
      keywords: ['a'],
      monkey: 'business',
    });
  });

  test('scrubTextSecrets matches export patterns', () => {
    expect(scrubTextSecrets('prefix sk-1234567890123456 suffix')).toContain('[REDACTED]');
    expect(scrubTextSecrets('Use Bearer eyJhbGciOiJIUzI1NiJ9.token')).toContain('[REDACTED]');
  });
});