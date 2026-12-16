#!/usr/bin/env node
/**
 * Generic review-packet exporter for ~16k-token local model sessions.
 * Copy to your tool repo; point --config at slices.config.json + app-context.md.
 *
 *   node export-review-slices.mjs init --repo-root .
 *   node export-review-slices.mjs list --config review/slices.config.json
 *   node export-review-slices.mjs export --all --config review/slices.config.json \
 *     --repo-root . --out review-packets
 *   node export-review-slices.mjs export --all --clone --config ... --out ...
 */
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, globSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));

export function loadConfig(configPath) {
  return JSON.parse(readFileSync(configPath, 'utf8'));
}

export function loadAppContext(config, configDir, overridePath) {
  const rel = overridePath ?? config.appContextFile ?? 'review/app-context.md';
  const path = resolve(configDir, rel);
  return readFileSync(path, 'utf8');
}

export function checkRepoMarkers(repoRoot, config) {
  const markers = config.repoMarkers?.paths ?? [];
  if (markers.length === 0) return true;
  return markers.every((p) => existsSync(join(repoRoot, p)));
}

export function assertRepoRoot(repoRoot, config, usedClone) {
  if (checkRepoMarkers(repoRoot, config)) return;
  const markers = (config.repoMarkers?.paths ?? ['(none configured)']).join(', ');
  const name = config.projectName ?? 'target project';
  const hint = usedClone
    ? `Clone finished but ${name} markers not found under:\n  ${repoRoot}\nExpected files: ${markers}`
    : `Not a ${name} checkout:\n  ${repoRoot}\nExpected marker files: ${markers}\n\nUse --clone or fix --repo-root.`;
  throw new Error(hint);
}

export function resolveSliceEntries(slice, repoRoot) {
  const include = slice.include ?? {};
  const entries = [];
  const seen = new Set();
  const add = (rel, partial) => {
    const key = partial ? `${rel}:${partial.startLine}-${partial.endLine ?? 'end'}` : rel;
    if (seen.has(key)) return;
    seen.add(key);
    entries.push(partial ? { rel, partial } : { rel });
  };
  for (const rel of include.paths ?? []) add(rel.replace(/^\//, ''));
  for (const pattern of include.globs ?? []) {
    for (const rel of globSync(pattern, { cwd: repoRoot, nodir: true }).sort()) {
      if (!rel.includes('node_modules')) add(rel);
    }
  }
  for (const partial of include.partials ?? []) {
    add(partial.path.replace(/^\//, ''), {
      path: partial.path.replace(/^\//, ''),
      startLine: partial.startLine,
      endLine: partial.endLine ?? null,
    });
  }
  return entries;
}

export function materializeEntries(repoRoot, entries) {
  const files = [];
  const missing = [];
  for (const entry of entries) {
    const rel = entry.rel;
    const abs = join(repoRoot, rel);
    if (!existsSync(abs)) {
      missing.push(rel);
      continue;
    }
    const raw = readFileSync(abs, 'utf8');
    if (entry.partial) {
      const lines = raw.split('\n');
      const start = Math.max(1, entry.partial.startLine);
      const end =
        entry.partial.endLine == null ? lines.length : Math.min(entry.partial.endLine, lines.length);
      const excerpt = lines.slice(start - 1, end).join('\n');
      files.push({
        rel: `${rel} (lines ${start}-${end})`,
        content: excerpt,
        lines: end - start + 1,
        chars: excerpt.length,
        excerpt: true,
      });
    } else {
      files.push({
        rel,
        content: raw,
        lines: raw.split('\n').length,
        chars: raw.length,
        excerpt: false,
      });
    }
  }
  return { files, missing };
}

export function buildInitialPrompt(slice, config, appContext) {
  const waveLabel = config.waves?.[slice.wave] ?? slice.wave;
  const lenses = (slice.securityLenses ?? []).map((l) => `- ${l}`).join('\n');
  const edges = (slice.edgeCases ?? []).map((e) => `- ${e}`).join('\n');
  const tests = (slice.relatedTests ?? slice.playwright ?? []).map((p) => `- \`${p}\``).join('\n');
  const project = config.projectName ?? 'this repository';
  const repoUrl = config.publicRepoUrl ?? '(see clone URL)';

  return `<!-- Review packet ${slice.id} -->

# Session start — read this first

You are reviewing **one slice** of **${project}** (${repoUrl}).

## This slice

| Field | Value |
|-------|--------|
| **Packet** | \`${slice.id}\` — ${slice.title} |
| **Wave** | \`${slice.wave}\` — ${waveLabel} |
| **Focus** | ${slice.summary} |
| **Target context** | ~${config.recommendedContextTokens ?? 16000} tokens |

### Security / review lenses
${lenses || '- Use the general checklist below'}

### Edge cases to hunt
${edges || '- Use judgment from checklist'}

### Related automated tests
${tests || '- None listed'}

---

## Application context

${appContext}

---

## Sources

Load \`bundle.md\` or \`sources/\` next. Reply using the **Output format** in application context.
`;
}

function estimateTokens(chars) {
  return Math.ceil(chars / 4);
}

export function exportSlice(slice, opts) {
  const entries = resolveSliceEntries(slice, opts.repoRoot);
  const { files, missing } = materializeEntries(opts.repoRoot, entries);
  if (missing.length) {
    const msg = `[${slice.id}] missing:\n${missing.map((m) => `  - ${m}`).join('\n')}`;
    if (opts.strict) throw new Error(msg);
    console.warn(msg);
  }
  if (files.length === 0) {
    throw new Error(`[${slice.id}] no sources — fix --repo-root or --clone`);
  }

  const slug = `${slice.id}-${slice.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}`;
  const packetDir = join(opts.outDir, slug);
  mkdirSync(join(packetDir, 'sources'), { recursive: true });

  const prompt = buildInitialPrompt(slice, opts.config, opts.appContext);
  writeFileSync(join(packetDir, '00-INITIAL-PROMPT.md'), prompt, 'utf8');

  const sourceChars = files.reduce((n, f) => n + f.chars, 0);
  const total = sourceChars + prompt.length;
  const manifest = {
    id: slice.id,
    title: slice.title,
    wave: slice.wave,
    files: files.map((f) => ({ path: f.rel, lines: f.lines, chars: f.chars })),
    missing,
    sizes: {
      estimatedTotalTokens: estimateTokens(total),
      estimatedSourceTokens: estimateTokens(sourceChars),
    },
    warning:
      estimateTokens(total) > (opts.config.recommendedContextTokens ?? 16000) * 0.85
        ? 'May exceed 16k context — split slice or multi-turn attachments.'
        : null,
  };
  writeFileSync(join(packetDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

  if (opts.copyFiles) {
    for (const f of files) {
      const safe = f.rel.replace(/[/\\:*?"<>|() ]/g, '_');
      writeFileSync(join(packetDir, 'sources', safe), f.content, 'utf8');
    }
  }
  if (opts.bundle) {
    const parts = ['# Source bundle\n'];
    for (const f of files) {
      parts.push(`\n---\n## \`${f.rel}\`\n\n\`\`\`\n${f.content}\n\`\`\`\n`);
    }
    writeFileSync(join(packetDir, 'bundle.md'), parts.join(''));
  }
  return { packetDir, manifest };
}

function cmdInit(repoRoot) {
  const review = join(repoRoot, 'review');
  mkdirSync(review, { recursive: true });
  const ctx = join(review, 'app-context.md');
  const cfg = join(review, 'slices.config.json');
  if (!existsSync(ctx)) {
    writeFileSync(
      ctx,
      `# Project context for local review\n\nDescribe the product, trust boundaries, untrusted inputs, and checklist.\n`,
    );
  }
  if (!existsSync(cfg)) {
    writeFileSync(
      cfg,
      JSON.stringify(
        {
          version: 1,
          projectName: 'My Project',
          recommendedContextTokens: 16000,
          publicRepoUrl: '',
          repoMarkers: { paths: ['README.md'] },
          appContextFile: 'review/app-context.md',
          waves: { W1: 'First wave' },
          slices: [
            {
              id: 'R01',
              title: 'Example slice',
              wave: 'W1',
              summary: 'Replace with real scope',
              securityLenses: ['Trust boundaries'],
              edgeCases: ['Fail-closed paths'],
              relatedTests: [],
              include: { paths: ['README.md'] },
            },
          ],
        },
        null,
        2,
      ) + '\n',
    );
  }
  console.error(`Scaffolded ${review}/ (edit slices.config.json then export)`);
}

function main() {
  const argv = process.argv.slice(2);
  const cmd = argv[0];
  if (!cmd || cmd === '--help' || cmd === '-h') {
    console.error(`Usage:
  export-review-slices.mjs init --repo-root PATH
  export-review-slices.mjs list --config PATH
  export-review-slices.mjs export --all|--id ID|--wave W1 --config PATH --out DIR
    [--repo-root PATH] [--clone [URL]] [--app-context PATH] [--strict] [--no-bundle] [--no-copy]`);
    process.exit(cmd ? 0 : 1);
  }

  const getArg = (name) => {
    const i = argv.indexOf(name);
    return i === -1 ? null : argv[i + 1];
  };
  const hasFlag = (name) => argv.includes(name);

  if (cmd === 'init') {
    cmdInit(resolve(getArg('--repo-root') ?? '.'));
    return;
  }

  const configPath = resolve(getArg('--config') ?? 'review/slices.config.json');
  const configDir = dirname(configPath);
  const config = loadConfig(configPath);
  const appContext = loadAppContext(config, configDir, getArg('--app-context'));

  if (cmd === 'list') {
    for (const s of config.slices) console.log(`${s.id}\t${s.wave}\t${s.title}`);
    return;
  }

  if (cmd !== 'export') throw new Error(`Unknown command: ${cmd}`);

  const outDir = resolve(getArg('--out') ?? 'review-packets');
  mkdirSync(outDir, { recursive: true });

  let repoRoot = resolve(getArg('--repo-root') ?? '.');
  const cloneFlag = argv.indexOf('--clone');
  let usedClone = false;
  if (cloneFlag !== -1) {
    usedClone = true;
    const url =
      argv[cloneFlag + 1] && !argv[cloneFlag + 1].startsWith('--')
        ? argv[cloneFlag + 1]
        : config.publicRepoUrl;
    if (!url) throw new Error('--clone needs publicRepoUrl in config or URL argument');
    repoRoot = join(outDir, '.repo');
    rmSync(repoRoot, { recursive: true, force: true });
    mkdirSync(dirname(repoRoot), { recursive: true });
    execFileSync('git', ['clone', '--depth', '1', url, repoRoot], { stdio: 'inherit' });
  }

  assertRepoRoot(repoRoot, config, usedClone);

  let slices = config.slices;
  const id = getArg('--id');
  const wave = getArg('--wave');
  if (id) slices = slices.filter((s) => s.id === id);
  else if (wave) slices = slices.filter((s) => s.wave === wave);
  else if (!hasFlag('--all')) throw new Error('export needs --all, --id, or --wave');

  const index = [];
  for (const slice of slices) {
    const { packetDir, manifest } = exportSlice(slice, {
      repoRoot,
      outDir,
      config,
      appContext,
      bundle: !hasFlag('--no-bundle'),
      copyFiles: !hasFlag('--no-copy'),
      strict: hasFlag('--strict'),
    });
    index.push({ id: slice.id, dir: relative(process.cwd(), packetDir), tokens: manifest.sizes.estimatedTotalTokens });
    console.error(`Wrote ${relative(process.cwd(), packetDir)} (~${manifest.sizes.estimatedTotalTokens} tokens)`);
  }
  writeFileSync(join(outDir, 'INDEX.json'), `${JSON.stringify({ repoRoot, packets: index }, null, 2)}\n`);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    main();
  } catch (e) {
    console.error(e.message ?? e);
    process.exit(1);
  }
}