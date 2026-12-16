import { describe, expect, it } from 'vitest';
import { suggestedSaveBasename } from './safeFilename.js';

describe('suggestedSaveBasename', () => {
  it('returns a plain basename unchanged', () => {
    expect(suggestedSaveBasename('report.md')).toBe('report.md');
  });

  it('strips directory components', () => {
    expect(suggestedSaveBasename('../../.ssh/authorized_keys')).toBe('authorized_keys');
    expect(suggestedSaveBasename('..\\secret.json')).toBe('secret.json');
  });

  it('falls back when the basename is empty or special', () => {
    expect(suggestedSaveBasename('')).toBe('export.txt');
    expect(suggestedSaveBasename('   ')).toBe('export.txt');
    expect(suggestedSaveBasename('..')).toBe('export.txt');
    expect(suggestedSaveBasename('../')).toBe('export.txt');
  });

  it('rejects embedded NUL bytes', () => {
    expect(suggestedSaveBasename('ok\0bad.txt')).toBe('export.txt');
  });
});