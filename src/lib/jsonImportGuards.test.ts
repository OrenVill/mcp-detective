import { describe, expect, test } from 'vitest';
import {
  findUnsafeImportKeyPath,
  isUnsafeImportKey,
  unsafeImportKeyMessage,
} from './jsonImportGuards';

describe('jsonImportGuards', () => {
  test('flags prototype pollution key names', () => {
    expect(isUnsafeImportKey('__proto__')).toBe(true);
    expect(isUnsafeImportKey('constructor')).toBe(true);
    expect(isUnsafeImportKey('prototype')).toBe(true);
    expect(isUnsafeImportKey('url')).toBe(false);
  });

  test('findUnsafeImportKeyPath locates nested unsafe keys', () => {
    const polluted = JSON.parse(
      '{"mcpServers":{"srv":{"headers":{"__proto__":{"polluted":true}}}}}',
    );
    expect(findUnsafeImportKeyPath(polluted)).toBe('mcpServers.srv.headers.__proto__');
  });

  test('unsafeImportKeyMessage describes the offending key', () => {
    const msg = unsafeImportKeyMessage('steps[0].args.__proto__');
    expect(msg).toContain('__proto__');
    expect(msg).toContain('steps[0].args.__proto__');
  });
});