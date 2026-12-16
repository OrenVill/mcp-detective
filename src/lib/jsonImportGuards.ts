/** Property names that must not appear in untrusted JSON import trees. */
const UNSAFE_IMPORT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function isUnsafeImportKey(key: string): boolean {
  return UNSAFE_IMPORT_KEYS.has(key);
}

/**
 * Returns a dotted path to the first unsafe key in `value`, or null when clean.
 * Uses `Object.keys` only so inherited prototype keys are ignored.
 */
export function findUnsafeImportKeyPath(value: unknown, path = ''): string | null {
  if (value === null || typeof value !== 'object') return null;

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const found = findUnsafeImportKeyPath(value[i], path ? `${path}[${i}]` : `[${i}]`);
      if (found) return found;
    }
    return null;
  }

  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (isUnsafeImportKey(key)) {
      return path ? `${path}.${key}` : key;
    }
    const childPath = path ? `${path}.${key}` : key;
    const found = findUnsafeImportKeyPath(record[key], childPath);
    if (found) return found;
  }
  return null;
}

/** Human-readable import error when polluted keys are present. */
export function unsafeImportKeyMessage(path: string): string {
  return `Unsafe property name "${path.split('.').pop() ?? path}" at ${path || 'root'}`;
}