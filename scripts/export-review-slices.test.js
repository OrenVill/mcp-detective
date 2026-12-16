import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  buildInitialPrompt,
  buildManifest,
  exportSlice,
  loadConfig,
  resolveSliceEntries,
  materializeEntries,
  isMcpDetectiveRepo,
} from './export-review-slices.mjs';

describe('export-review-slices', () => {
  const config = loadConfig();

  it('isMcpDetectiveRepo recognizes this repository', () => {
    expect(isMcpDetectiveRepo(process.cwd())).toBe(true);
  });

  it('lists every slice with a unique id', () => {
    const ids = config.slices.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('resolveSliceEntries expands globs under vault', () => {
    const slice = config.slices.find((s) => s.id === 'R19');
    const entries = resolveSliceEntries(slice, process.cwd());
    expect(entries.some((e) => e.rel.includes('src/lib/vault/service.ts'))).toBe(true);
  });

  it('materializeEntries extracts App.tsx partial ranges', () => {
    const slice = config.slices.find((s) => s.id === 'R36a');
    const entries = resolveSliceEntries(slice, process.cwd());
    const { files } = materializeEntries(process.cwd(), entries);
    expect(files).toHaveLength(1);
    expect(files[0].lines).toBeLessThanOrEqual(400);
    expect(files[0].rel).toContain('lines 1-400');
  });

  it('buildInitialPrompt names the slice and wave', () => {
    const slice = config.slices.find((s) => s.id === 'R05');
    const prompt = buildInitialPrompt(slice, config, 'APP CONTEXT');
    expect(prompt).toContain('R05');
    expect(prompt).toContain('Stdio bridge');
    expect(prompt).toContain('APP CONTEXT');
    expect(prompt).toContain('W1');
  });

  it('exportSlice writes prompt, manifest, bundle, and sources', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mcp-review-'));
    const repo = join(tmp, 'repo');
    mkdirSync(repo, { recursive: true });
    writeFileSync(join(repo, 'sample.js'), 'export const x = 1;\n', 'utf8');

    const slice = {
      id: 'T01',
      title: 'Sample',
      wave: 'W0',
      summary: 'Test slice',
      securityLenses: ['lens'],
      edgeCases: ['edge'],
      playwright: [],
      include: { paths: ['sample.js'] },
    };

    const appContext = 'Minimal context';
    const { manifest } = exportSlice(slice, {
      repoRoot: repo,
      outDir: join(tmp, 'out'),
      config,
      appContext,
      bundle: true,
      copyFiles: true,
      strict: true,
    });

    expect(manifest.files).toHaveLength(1);
    expect(manifest.sizes.estimatedTotalTokens).toBeGreaterThan(0);
  });

  it('buildManifest warns when packet is large', () => {
    const slice = config.slices.find((s) => s.id === 'R31');
    const entries = resolveSliceEntries(slice, process.cwd());
    const { files } = materializeEntries(process.cwd(), entries);
    const manifest = buildManifest(slice, config, 'x'.repeat(5000), entries, files);
    if (manifest.sizes.estimatedTotalTokens > 13600) {
      expect(manifest.warning).toMatch(/16k/);
    }
  });
});