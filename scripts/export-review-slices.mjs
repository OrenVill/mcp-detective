#!/usr/bin/env node
/**
 * Export MCP Detective into review packets sized for ~16k-token local model sessions.
 *
 * Each packet includes:
 *   00-INITIAL-PROMPT.md  — app context + slice focus (paste this first in the chat)
 *   manifest.json         — metadata, file list, size estimates
 *   sources/              — copies of included files (or line-range excerpts)
 *   bundle.md             — optional single file with all sources (--bundle, default on export)
 *
 * Usage:
 *   node scripts/export-review-slices.mjs list [--json]
 *   node scripts/export-review-slices.mjs export [--id R01] [--wave W1] [--all]
 *     [--out review-packets] [--repo-root .] [--clone URL]
 *     [--no-bundle] [--no-copy] [--strict]
 *
 * From a fresh machine (shallow clone of the public repo):
 *   node scripts/export-review-slices.mjs export --all --clone
 */
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { globSync } from 'node:fs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_CONFIG = join(SCRIPT_DIR, 'review-slices.config.json');
const DEFAULT_APP_CONTEXT = join(SCRIPT_DIR, 'review-slices-app-context.md');

/** @typedef {{ path: string; startLine: number; endLine: number | null }} PartialFile */
/** @typedef {{ paths?: string[]; globs?: string[]; partials?: PartialFile[] }} IncludeSpec */
/** @typedef {{
 *   id: string; title: string; wave: string; summary: string;
 *   securityLenses: string[]; edgeCases: string[]; playwright: string[];
 *   include: IncludeSpec;
 * }} ReviewSlice */

export function loadConfig(configPath = DEFAULT_CONFIG) {
  return JSON.parse(readFileSync(configPath, 'utf8'));
}

export function loadAppContext(appContextPath = DEFAULT_APP_CONTEXT) {
  return readFileSync(appContextPath, 'utf8');
}

/** @param {string} repoRoot */
export function isMcpDetectiveRepo(repoRoot) {
  try {
    const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
    if (pkg.name === '@orenvill/mcp-detective') return true;
  } catch {
    /* fall through */
  }
  return existsSync(join(repoRoot, 'server.js')) && existsSync(join(repoRoot, 'src/App.tsx'));
}

/**
 * @param {string} repoRoot
 * @param {{ clone: string | null }} args
 */
export function assertRepoRoot(repoRoot, args) {
  if (isMcpDetectiveRepo(repoRoot)) return;

  const hint =
    args.clone === null
      ? `This directory is not an MCP Detective checkout (expected package @orenvill/mcp-detective or server.js + src/App.tsx):

  Resolved --repo-root: ${repoRoot}

Fix — pick one:
  • Clone the app automatically:
      node scripts/export-review-slices.mjs export --all --clone --out review-packets
  • Point at your real clone (not the literal placeholder path):
      node scripts/export-review-slices.mjs export --all --repo-root ~/code/mcp-detective --out review-packets
  • Run export from inside the mcp-detective repo (omit --repo-root).`
      : `After --clone, expected MCP Detective sources under:
  ${repoRoot}
Clone may have failed — check network/git and retry.`;

  throw new Error(hint);
}

/**
 * @param {ReviewSlice} slice
 * @param {string} repoRoot
 */
export function resolveSliceEntries(slice, repoRoot) {
  const include = slice.include ?? {};
  /** @type {{ rel: string; partial?: PartialFile }[]} */
  const entries = [];
  const seen = new Set();

  const add = (rel, partial) => {
    const key = partial ? `${rel}:${partial.startLine}-${partial.endLine ?? 'end'}` : rel;
    if (seen.has(key)) return;
    seen.add(key);
    entries.push(partial ? { rel, partial } : { rel });
  };

  for (const rel of include.paths ?? []) {
    add(rel.replace(/^\//, ''));
  }

  for (const pattern of include.globs ?? []) {
    const matches = globSync(pattern, {
      cwd: repoRoot,
      nodir: true,
      exclude: (name) => name.includes('node_modules'),
    });
    for (const rel of matches.sort()) add(rel);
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

/**
 * @param {string} repoRoot
 * @param {{ rel: string; partial?: PartialFile }[]} entries
 */
export function materializeEntries(repoRoot, entries) {
  /** @type {{ rel: string; abs: string; content: string; lines: number; chars: number; excerpt: boolean }[]} */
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
      const displayRel = `${rel} (lines ${start}-${end})`;
      files.push({
        rel: displayRel,
        abs,
        content: excerpt,
        lines: end - start + 1,
        chars: excerpt.length,
        excerpt: true,
      });
    } else {
      files.push({
        rel,
        abs,
        content: raw,
        lines: raw.split('\n').length,
        chars: raw.length,
        excerpt: false,
      });
    }
  }

  return { files, missing };
}

/**
 * @param {ReviewSlice} slice
 * @param {ReturnType<typeof loadConfig>} config
 * @param {string} appContext
 */
export function buildInitialPrompt(slice, config, appContext) {
  const waveLabel = config.waves?.[slice.wave] ?? slice.wave;
  const lenses = (slice.securityLenses ?? []).map((l) => `- ${l}`).join('\n');
  const edges = (slice.edgeCases ?? []).map((e) => `- ${e}`).join('\n');
  const pw = (slice.playwright ?? []).map((p) => `- \`${p}\``).join('\n');

  return `<!-- MCP Detective review packet ${slice.id} -->

# Session start — read this first

You are reviewing **one slice** of the **MCP Detective** repository (public: ${config.publicRepoUrl ?? 'https://github.com/OrenVill/mcp-detective'}).

## This slice

| Field | Value |
|-------|--------|
| **Packet** | \`${slice.id}\` — ${slice.title} |
| **Wave** | \`${slice.wave}\` — ${waveLabel} |
| **Focus** | ${slice.summary} |
| **Target context** | ~${config.recommendedContextTokens ?? 16000} tokens (prompt + attached sources) |

### Security lenses for this slice
${lenses || '- (use the general checklist below)'}

### Edge cases to hunt
${edges || '- (use your judgment from the checklist)'}

### Related Playwright specs (if any)
${pw || '- None listed — add if you find a gap'}

---

## Application context (all slices)

${appContext}

---

## Sources

Load the files in \`sources/\` or the \`bundle.md\` in this packet folder next, then answer using the **Output format** in the application context.
`;
}

export function estimateTokens(chars) {
  return Math.ceil(chars / 4);
}

/**
 * @param {ReviewSlice} slice
 * @param {ReturnType<typeof loadConfig>} config
 * @param {string} appContext
 * @param {{ rel: string; partial?: PartialFile }[]} entries
 * @param {ReturnType<typeof materializeEntries>['files']} files
 */
export function buildManifest(slice, config, appContext, entries, files) {
  const sourceChars = files.reduce((n, f) => n + f.chars, 0);
  const prompt = buildInitialPrompt(slice, config, appContext);
  const promptChars = prompt.length;

  return {
    id: slice.id,
    title: slice.title,
    wave: slice.wave,
    waveLabel: config.waves?.[slice.wave] ?? slice.wave,
    summary: slice.summary,
    recommendedContextTokens: config.recommendedContextTokens ?? 16000,
    files: files.map((f) => ({
      path: f.rel,
      lines: f.lines,
      chars: f.chars,
      excerpt: f.excerpt,
    })),
    requestedPaths: entries.map((e) => e.rel),
    sizes: {
      sourceChars,
      sourceLines: files.reduce((n, f) => n + f.lines, 0),
      promptChars,
      estimatedSourceTokens: estimateTokens(sourceChars),
      estimatedPromptTokens: estimateTokens(promptChars),
      estimatedTotalTokens: estimateTokens(sourceChars + promptChars),
    },
    warning:
      estimateTokens(sourceChars + promptChars) > (config.recommendedContextTokens ?? 16000) * 0.85
        ? 'Packet may exceed a 16k context window with this prompt; consider splitting further or omitting tests.'
        : null,
  };
}

export function buildBundle(files) {
  const parts = ['# Source bundle\n'];
  for (const f of files) {
    const ext = f.rel.includes('.') ? f.rel.split('.').pop() : '';
    const fence = ext === 'md' ? 'markdown' : ext || 'text';
    parts.push(`\n---\n\n## File: \`${f.rel}\`\n\n\`\`\`${fence}\n${f.content}\n\`\`\`\n`);
  }
  return parts.join('');
}

/**
 * @param {ReviewSlice} slice
 * @param {{ repoRoot: string; outDir: string; config: object; appContext: string; bundle: boolean; copyFiles: boolean; strict: boolean }} opts
 */
export function exportSlice(slice, opts) {
  const entries = resolveSliceEntries(slice, opts.repoRoot);
  const { files, missing } = materializeEntries(opts.repoRoot, entries);

  if (missing.length > 0) {
    const msg = `[${slice.id}] missing files:\n${missing.map((m) => `  - ${m}`).join('\n')}`;
    if (opts.strict) throw new Error(msg);
    console.warn(msg);
  }

  if (files.length === 0) {
    throw new Error(
      `[${slice.id}] no source files loaded — fix --repo-root or use --clone (see export error above).`,
    );
  }

  const slug = `${slice.id}-${slice.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}`;
  const packetDir = join(opts.outDir, slug);
  mkdirSync(join(packetDir, 'sources'), { recursive: true });

  const prompt = buildInitialPrompt(slice, opts.config, opts.appContext);
  writeFileSync(join(packetDir, '00-INITIAL-PROMPT.md'), prompt, 'utf8');

  const manifest = buildManifest(slice, opts.config, opts.appContext, entries, files);
  manifest.missing = missing;
  writeFileSync(join(packetDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  if (opts.copyFiles) {
    for (const f of files) {
      const safeName = f.rel.replace(/[/\\:*?"<>|() ]/g, '_');
      writeFileSync(join(packetDir, 'sources', safeName), f.content, 'utf8');
    }
  }

  if (opts.bundle) {
    writeFileSync(join(packetDir, 'bundle.md'), buildBundle(files), 'utf8');
  }

  return { packetDir, manifest };
}

function parseArgs(argv) {
  const args = {
    command: argv[2],
    json: false,
    id: null,
    wave: null,
    all: false,
    out: 'review-packets',
    repoRoot: null,
    clone: null,
    bundle: true,
    copyFiles: true,
    strict: false,
    config: DEFAULT_CONFIG,
    appContext: DEFAULT_APP_CONTEXT,
  };

  for (let i = 3; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') args.json = true;
    else if (a === '--all') args.all = true;
    else if (a === '--strict') args.strict = true;
    else if (a === '--no-bundle') args.bundle = false;
    else if (a === '--no-copy') args.copyFiles = false;
    else if (a === '--id') args.id = argv[++i];
    else if (a === '--wave') args.wave = argv[++i];
    else if (a === '--out') args.out = argv[++i];
    else if (a === '--repo-root') args.repoRoot = argv[++i];
    else if (a === '--clone') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) args.clone = 'default';
      else args.clone = argv[++i];
    }
    else if (a === '--config') args.config = argv[++i];
    else if (a === '--app-context') args.appContext = argv[++i];
    else {
      console.error(`Unknown argument: ${a}`);
      process.exit(1);
    }
  }

  return args;
}

function ensureRepoRoot(args, config) {
  const outAbs = resolve(process.cwd(), args.out);
  if (args.clone !== null) {
    const url = args.clone === 'default' || !args.clone ? config.publicRepoUrl : args.clone;
    const cloneDir = join(outAbs, '.repo');
    if (existsSync(cloneDir)) rmSync(cloneDir, { recursive: true, force: true });
    mkdirSync(dirname(cloneDir), { recursive: true });
    console.error(`Cloning ${url} → ${cloneDir}`);
    execFileSync('git', ['clone', '--depth', '1', url, cloneDir], { stdio: 'inherit' });
    return cloneDir;
  }
  return resolve(args.repoRoot ?? process.cwd());
}

function selectSlices(config, args) {
  let slices = config.slices;
  if (args.id) {
    slices = slices.filter((s) => s.id === args.id);
    if (slices.length === 0) {
      throw new Error(`Unknown slice id: ${args.id}`);
    }
  } else if (args.wave) {
    slices = slices.filter((s) => s.wave === args.wave);
    if (slices.length === 0) {
      throw new Error(`No slices in wave: ${args.wave}`);
    }
  } else if (!args.all) {
    throw new Error('export requires --id, --wave, or --all');
  }
  return slices;
}

function cmdList(config, args) {
  const rows = config.slices.map((s) => ({
    id: s.id,
    wave: s.wave,
    title: s.title,
    paths: (s.include?.paths?.length ?? 0) + (s.include?.globs?.length ?? 0) + (s.include?.partials?.length ?? 0),
  }));
  if (args.json) {
    console.log(JSON.stringify({ waves: config.waves, slices: rows }, null, 2));
    return;
  }
  console.log('MCP Detective review slices\n');
  for (const w of Object.keys(config.waves)) {
    console.log(`${w}: ${config.waves[w]}`);
    for (const r of rows.filter((x) => x.wave === w)) {
      console.log(`  ${r.id.padEnd(6)} ${r.title}`);
    }
    console.log('');
  }
  console.log(`Total: ${rows.length} packets. Export with:`);
  console.log('  node scripts/export-review-slices.mjs export --all --out review-packets');
}

function cmdExport(config, args) {
  const appContext = loadAppContext(args.appContext);
  const repoRoot = ensureRepoRoot(args, config);
  assertRepoRoot(repoRoot, args);
  const outDir = resolve(process.cwd(), args.out);
  mkdirSync(outDir, { recursive: true });

  const slices = selectSlices(config, args);
  const index = [];

  for (const slice of slices) {
    const result = exportSlice(slice, {
      repoRoot,
      outDir,
      config,
      appContext,
      bundle: args.bundle,
      copyFiles: args.copyFiles,
      strict: args.strict,
    });
    index.push({
      id: slice.id,
      dir: relative(process.cwd(), result.packetDir),
      estimatedTotalTokens: result.manifest.sizes.estimatedTotalTokens,
      warning: result.manifest.warning,
    });
    console.error(
      `Wrote ${relative(process.cwd(), result.packetDir)} (~${result.manifest.sizes.estimatedTotalTokens} tokens)`,
    );
  }

  writeFileSync(join(outDir, 'INDEX.json'), `${JSON.stringify({ repoRoot, packets: index }, null, 2)}\n`);

  const readme = `# MCP Detective review packets

Generated from \`${relative(process.cwd(), DEFAULT_CONFIG)}\`.

## How to use (16k local model)

For each folder:

1. Paste **\`00-INITIAL-PROMPT.md\`** into a new chat (app context + slice instructions).
2. Attach **\`bundle.md\`** or the files under **\`sources/\`**.
3. Save findings as \`<packet-id>-findings.md\` beside the packet (for example \`R01-findings.md\`).

Re-generate:

\`\`\`bash
node scripts/export-review-slices.mjs export --all --out review-packets
\`\`\`

Shallow clone of the public repo only:

\`\`\`bash
node scripts/export-review-slices.mjs export --all --clone --out review-packets
\`\`\`
`;
  writeFileSync(join(outDir, 'README.md'), readme, 'utf8');
  console.error(`\nIndex: ${join(outDir, 'INDEX.json')}`);
}

function main() {
  const args = parseArgs(process.argv);
  const config = loadConfig(args.config);

  if (args.command === 'list') cmdList(config, args);
  else if (args.command === 'export') cmdExport(config, args);
  else {
    console.error(`Usage:
  node scripts/export-review-slices.mjs list [--json]
  node scripts/export-review-slices.mjs export [--id R01] [--wave W1] [--all] [--out review-packets]
    [--repo-root PATH] [--clone [URL]] [--no-bundle] [--no-copy] [--strict]`);
    process.exit(1);
  }
}

const isMain =
  process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMain) main();