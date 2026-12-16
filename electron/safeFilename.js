import { basename } from 'node:path';

/** Renderer-supplied names must not carry path components into native save UI. */
export function suggestedSaveBasename(filename) {
  if (typeof filename !== 'string') return 'export.txt';
  const base = basename(filename.replace(/\\/g, '/').trim());
  if (!base || base === '.' || base === '..' || base.includes('\0')) return 'export.txt';
  return base;
}