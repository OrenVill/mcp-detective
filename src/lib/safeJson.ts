const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function isDangerousObjectKey(key: string): boolean {
  return DANGEROUS_KEYS.has(key);
}

/** Strip prototype-pollution keys from plain objects (deep). Arrays recurse; leaves copy. */
export function stripDangerousKeys(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => stripDangerousKeys(item));
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (isDangerousObjectKey(key)) continue;
    out[key] = stripDangerousKeys(child);
  }
  return out;
}