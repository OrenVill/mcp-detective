/** HTTP header names redacted in full when used as argument keys. */
const SENSITIVE_HEADER_KEYS =
  /^(authorization|proxy-authorization|x-api-key|cookie|set-cookie)$/i;

/** Underscore/hyphen segments that mark a key as credential-bearing. */
const SENSITIVE_KEY_SEGMENTS = new Set([
  'token',
  'secret',
  'password',
  'apikey',
  'authorization',
  'cookie',
  'bearer',
]);

const TEXT_SECRET_PATTERNS: RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{8,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]+\b/gi,
  /\bghp_[A-Za-z0-9]+\b/g,
  /\bBasic\s+[A-Za-z0-9+/=]+\b/gi,
];

function normalizeArgKey(key: string): string {
  return key
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .replace(/[-\s]+/g, '_')
    .toLowerCase();
}

export function isSensitiveArgKey(key: string): boolean {
  if (SENSITIVE_HEADER_KEYS.test(key)) return true;
  const norm = normalizeArgKey(key);
  if (/^api[_-]?key$/.test(norm)) return true;
  if (
    /^(access|refresh|auth)[_-]token$/.test(norm) ||
    /^(client[_-])?secret$/.test(norm) ||
    norm === 'password' ||
    norm === 'bearer'
  ) {
    return true;
  }
  const segments = norm.split('_').filter(Boolean);
  return segments.some((seg) => SENSITIVE_KEY_SEGMENTS.has(seg));
}

/** Recursively redact sensitive keys and scrub secret-like substrings in strings. */
export function redactSensitiveValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return typeof value === 'string' ? scrubTextSecrets(value) : value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveValue(item));
  }
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    out[key] = isSensitiveArgKey(key) ? '[REDACTED]' : redactSensitiveValue(val);
  }
  return out;
}

export function scrubTextSecrets(text: string): string {
  let out = text;
  for (const pattern of TEXT_SECRET_PATTERNS) {
    out = out.replace(pattern, '[REDACTED]');
  }
  return out;
}