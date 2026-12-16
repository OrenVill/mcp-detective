---
name: local-16k-review-slices
description: >-
  Use when splitting any repository into review packets for a local model with a
  small context window (~16k tokens), orchestrating security or edge-case passes,
  or building slice exporters with per-packet initial prompts. Triggers: "review
  slices", "16k context", "subdivide the repo for local AI", "review packets",
  "FINDINGS.md rollup", empty export packets, --repo-root / wrong cwd export.
version: 1
---

# Local 16k review slices (any project)

## Overview

Split a codebase into **small, ordered packets**. Each packet is a folder with an **initial prompt** (what the app is + what this slice is) and **source attachments** sized for a **~16k-token** local chat. An **orchestrator agent** runs one packet per session, writes `FINDINGS.md`, then rolls up a summary.

**Core principle:** The **tool directory** (scripts that export packets) is not the **target repo**. Exports must use `--repo-root` or `--clone` pointing at the real project.

## When to use

- Local/open model with limited context (8k–16k)
- Security, correctness, or edge-case review at scale
- Handoff from a cloud agent to a local orchestrator

**When not to use:** Single-file or tiny repos (one chat is enough), or agents with full repo + large context.

## Standard packet layout

```text
<output-dir>/
├── INDEX.json
├── README.md
└── R01-slice-slug/
    ├── 00-INITIAL-PROMPT.md   # always paste first
    ├── bundle.md              # optional single attachment
    ├── sources/               # optional split files
    ├── manifest.json          # sizes, warnings
    └── FINDINGS.md            # orchestrator fills
```

## How to subdivide (any repo)

### Sizing

| Budget | Rule of thumb |
|--------|----------------|
| Total context | ~16k tokens |
| Prompt + checklist | ~4–5k (keep `app-context` focused) |
| Code per packet | ~350–700 LOC, **always include matching tests** |

Check after export: `manifest.json` → `sizes.estimatedTotalTokens`. If &gt; ~13.5k, split the slice or attach `sources/` in multiple turns.

### Slice boundaries (priority order)

1. **Trust boundaries** — auth, network listeners, IPC, child processes, file I/O, secrets
2. **Data flow** — persistence, crypto, import/export parsers
3. **Untrusted input** — user/server content rendered or evaluated
4. **Core domain logic** — pure modules under `lib/`, `internal/`, etc.
5. **UI / glue** — large `App.*` split by line ranges (`partials` in config)
6. **Tests alignment** — e2e/integration specs mapped to slices (validation, not a substitute for reading code)

### Slice metadata (each packet)

- **id** — `R01`, `R02`, … stable ids  
- **wave** — `W1`, `W2`, … execution order  
- **title / summary** — one line for humans  
- **securityLenses** — what to stare at in this slice  
- **edgeCases** — explicit hunt list  
- **relatedTests** — paths to e2e tests that should cover findings  
- **include** — `paths`, `globs`, or `partials` (line ranges for huge files)

Store definitions in **`review/slices.config.json`** in the target repo (or tool-side config with explicit `--repo-root`).

### Shared app context

One file reused in every initial prompt, e.g. **`review/app-context.md`**:

- What the product is (2–3 short paragraphs)
- Architecture surfaces (web, CLI, mobile, workers)
- Global untrusted-input assumptions
- **Checklist** (trust boundary, fail-closed, secrets, injection, concurrency)
- **Output format** for the local model (findings by severity, missing tests)

Per-slice file only adds: id, wave, lenses, edge cases, related tests — then includes full app context.

## Per-packet local model workflow

1. **New chat** (no carry-over).  
2. Paste **`00-INITIAL-PROMPT.md`**.  
3. Attach **`bundle.md`** or **`sources/`** (split if over budget).  
4. Save model output → **`FINDINGS.md`**.  
5. Tracker: all slice ids **done / waived / needs-split**.

## Orchestrator agent brief (copy to local coordinator)

```text
You run review packets from <output-dir>/INDEX.json. One packet = one new chat.
Paste 00-INITIAL-PROMPT.md first, then sources. Never review ~1k-token packets
(prompt only) — re-export with correct --repo-root or --clone.
Order: by wave (boundaries before UI). Dedup findings across slices.
Deliver: SECURITY-REVIEW-SUMMARY.md (critical/high first + test gaps).
Follow skill: local-16k-review-slices.
```

## Generic exporter (template)

This skill ships a **project-agnostic** Node script in `templates/export-review-slices.mjs`. Copy into the target repo or a sidecar tool repo:

```bash
# Sidecar layout (recommended)
~/code/<project>-review-tool/
  scripts/export-review-slices.mjs    # from skill template
  scripts/slices.config.json          # or point at target repo's review/slices.config.json

cd ~/code/<project>-review-tool
node scripts/export-review-slices.mjs export --all --clone <git-url> --out review-packets
node scripts/export-review-slices.mjs export --all --repo-root ~/code/<project> --out review-packets
```

Config keys: see `references/slices-config-schema.md`.

**Repo identity check:** Config may set `repoMarkers.paths` (e.g. `package.json` + `src/main.*`) so export fails fast when `--repo-root` is wrong.

## Bootstrap a new project

1. Add `review/app-context.md` (product + checklist).  
2. Add `review/slices.config.json` (waves + slices). Start with ~10–20 slices; split when manifests warn.  
3. Copy `templates/export-review-slices.mjs` to tool `scripts/`.  
4. `export --all --repo-root ...` → tune config until no packet exceeds budget.  
5. Install this skill on devices that run the orchestrator.

## Install on device

```bash
bash ~/.cursor/skills/local-16k-review-slices/scripts/install-on-device.sh
```

Or one-liner (after skill files exist locally):

```bash
curl -fsSL "<url-to-install-on-device.sh>" | bash
```

Sets `~/.cursor/skills/local-16k-review-slices/` and optional alias `review-slices-export` (override with `REVIEW_SLICES_ALIAS`).

## MCP Detective example

Project-specific slice lists live in that repo’s branch/tooling; this skill is the **general method**. Use packet ids there only as an example of wave ordering (guards → IPC → UI → e2e).