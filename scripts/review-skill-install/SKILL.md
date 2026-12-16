---
name: mcp-detective-review-slices
description: >-
  Use when orchestrating local ~16k-context security and edge-case reviews of the
  MCP Detective repo via pre-exported review packets, a slice exporter script, or
  an mcp-review-tool folder on the developer machine. Triggers: "review slices",
  "R05 packet", "mcp-review-tool", "export-review-slices", "local model code review",
  "16k context audit", empty ~1k token packets, --clone/--repo-root export errors,
  coordinating FINDINGS.md across R00–R39.
version: 1
---

# MCP Detective — local review slices

## Overview

MCP Detective is split into **43 review packets** (`R00`–`R39`). A small Node exporter writes folders under `review-packets/` with an **initial prompt per slice** plus source bundles. You orchestrate a **local model (~16k context)** through one packet per chat, collect `FINDINGS.md`, and roll up severity.

**Core rule:** The exporter tool directory (`mcp-review-tool`) is **not** the app. Sources must come from `--clone` or `--repo-root` pointing at a real **mcp-detective** checkout.

## When to use

- Human has or wants `~/code/mcp-review-tool/` with generated `review-packets/`
- Security / edge-case pass with a small context window
- Another agent needs the workflow without re-deriving slice boundaries

**When not to use:** General feature work on MCP Detective (use repo `CLAUDE.md`), or cloud-only agents with full repo checkout and no local model.

## Device layout

```text
~/code/mcp-review-tool/
├── scripts/
│   ├── export-review-slices.mjs
│   ├── review-slices.config.json
│   └── review-slices-app-context.md
└── review-packets/
    ├── INDEX.json
    └── R05-stdio-bridge-subprocess-spawn/
        ├── 00-INITIAL-PROMPT.md   # paste first
        ├── bundle.md              # attach (or sources/)
        ├── manifest.json
        └── FINDINGS.md            # you create
```

Optional clone cache: `review-packets/.repo/` (safe to delete after export).

## Export commands (human or you via shell)

```bash
cd ~/code/mcp-review-tool

node scripts/export-review-slices.mjs list

# Recommended: shallow-clone public app into review-packets/.repo
node scripts/export-review-slices.mjs export --all --clone --out review-packets

# Existing clone
node scripts/export-review-slices.mjs export --all --repo-root ~/code/mcp-detective --out review-packets

node scripts/export-review-slices.mjs export --id R05 --out review-packets
node scripts/export-review-slices.mjs export --wave W1 --out review-packets
```

### Invalid export (must reject)

- **~1000 tokens** per packet and **missing files** warnings → wrong `--repo-root`, or cwd is only `scripts/` without `--clone`
- **Fix:** re-run with `--clone` or correct `--repo-root` (never the literal `/path/to/mcp-detective`)

### Valid export sanity check

```bash
jq '.sizes.estimatedTotalTokens, (.files | length)' \
  review-packets/R05-stdio-bridge-subprocess-spawn/manifest.json
```

Expect **multiple files** and **~4000+** tokens for R05.

## Per-packet local model workflow

1. New chat (fresh context).
2. Paste entire **`00-INITIAL-PROMPT.md`**.
3. Attach **`bundle.md`** unless over budget; then attach **`sources/`** in multiple turns (code first, tests second).
4. Require output: findings by severity, missing tests, open questions (format is in the prompt).
5. Save reply as **`FINDINGS.md`** in the packet folder.
6. Update coverage tracker (all 43 ids).

**Untrusted input assumption (every slice):** MCP server tool names, descriptions, schemas, results, resources, prompts.

## 16k token budget

Estimate: `chars / 4`. `manifest.json` → `sizes.estimatedTotalTokens`.

**Usually need split or multi-turn attachments:**

| ID | ~Tokens |
|----|---------|
| R35 | 22k |
| R24, R31, R32 | ~19k |
| R00 | ~19k (skim once; optional README-only) |

Most other packets are single-shot friendly (&lt; ~15k).

## Review order (waves)

| Wave | IDs | Focus |
|------|-----|--------|
| W0 | R00 | Threat model |
| W1 | R01–R07 | Node attack surface |
| W2 | R08–R13 | Electron IPC |
| W3 | R14–R18 | Host seam, mcpClient |
| W4 | R19–R21 | Vault, secrets, OAuth |
| W5 | R22–R25 | XSS, forms, discovery, reverse |
| W6 | R26–R31 | Agent + trust libs |
| W7 | R32–R36c | UI + App.tsx thirds |
| W8 | R37–R39 | Playwright alignment |

Prefer **W1→W8** before trusting UI-only passes. Parallelize within a wave if needed.

## Orchestrator duties

1. **Coverage** — 43/43 or waived with reason.
2. **Dedup** — Same finding across packets (e.g. R01 + R03 on guards).
3. **Rollup** — `SECURITY-REVIEW-SUMMARY.md`: critical/high first; map RCE (R05, R08–R10), proxy (R04, R06), XSS (R22), secrets (R19–R20).
4. **Reject bogus runs** — Empty sources / ~1k tokens → re-export before review.

## Bootstrap tool on a new machine

Run the install script from this skill (see **Install on device** below) or:

```bash
mkdir -p ~/code/mcp-review-tool/scripts && cd ~/code/mcp-review-tool/scripts
BASE="https://raw.githubusercontent.com/OrenVill/mcp-detective/cursor/review-slice-export-script-6da8/scripts"
curl -fsSL "$BASE/export-review-slices.mjs" -o export-review-slices.mjs
curl -fsSL "$BASE/review-slices-app-context.md" -o review-slices-app-context.md
curl -fsSL "$BASE/review-slices.config.json" -o review-slices.config.json
```

If the branch is gone, copy `scripts/` from a full **mcp-detective** clone.

## Install on device

From any machine with bash:

```bash
bash ~/.cursor/skills/mcp-detective-review-slices/scripts/install-on-device.sh
```

Or one-liner after skill is in the personal store (Cursor syncs `/cursor/stores/user/skills/`):

```bash
curl -fsSL "file://${HOME}/.cursor/skills/mcp-detective-review-slices/scripts/install-on-device.sh" -o /tmp/install-mcp-review.sh && bash /tmp/install-mcp-review.sh
```

The installer copies this skill to `~/.cursor/skills/mcp-detective-review-slices/` and can bootstrap `~/code/mcp-review-tool/scripts/` from GitHub.

## Reference

Wave details and orchestrator handoff: `references/orchestrator-handoff.md`