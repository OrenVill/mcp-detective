# Orchestrator handoff (local AI)

## Mission

Run **43 packet reviews** of [OrenVill/mcp-detective](https://github.com/OrenVill/mcp-detective) using a **local ~16k context** model. Inputs are files under `review-packets/`; the model does not need git unless the human adds it.

## MCP Detective (shared context)

Vite + React + TypeScript MCP client/investigator: HTTP + stdio transports, CLI (`server.js`), Electron main-process MCP, encrypted vault, Agent Chat with approval-gated tool calls, devtools for protocol/schema/trust.

**High-risk subsystems**

- `request-guard.js` + local interceptors
- `stdio-bridge.js` (subprocess spawn)
- `proxy.js` / `llm-proxy.js` / oauth proxies
- Electron IPC + `senderGuard.js`
- Vault + `secretFields` / `SecretInput`
- `markdown.ts` + `InertHtmlPreview` (XSS)

## Per-packet steps

1. `00-INITIAL-PROMPT.md` → paste first  
2. `bundle.md` or `sources/*` → attach  
3. Model output → `FINDINGS.md`  
4. Mark packet done in tracker  

## Oversized packets

R35, R24, R31, R32, R00 — split attachments or omit tests for that slice only.

## Final artifact

`SECURITY-REVIEW-SUMMARY.md`: table of critical/high, deduped narratives, suggested tests (cite `tests/release/` or `tests/electron/` from packet prompts).

## Packet index

List ids: `node scripts/export-review-slices.mjs list` or read `review-packets/INDEX.json`.