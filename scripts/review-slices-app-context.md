# MCP Detective — context for security / edge-case review

MCP Detective is a Vite + React + TypeScript app that connects to MCP (Model Context Protocol) servers over streamable HTTP or stdio. Users add endpoints; the app connects, lists tools, and builds forms to invoke them. It also ships developer tooling (Protocol Inspector, Schema Lab, Replay Suites, Scenario Runner, Agent Chat, trust evaluators).

The same UI ships three ways:

1. **Browser / CLI** — static `server.js` serves `dist/`; browser MCP uses a same-origin proxy (`proxy.js`), stdio uses `stdio-bridge.js` (spawns subprocesses). Local interceptors: `/__mcp_proxy`, `/__mcp_stdio`, `/__vault_storage`, `/__app_data`, `/__llm_proxy`. Every interceptor is gated by `request-guard.js` (Origin / Sec-Fetch-Site + pinned Host). **The socket client IP is not trusted.**
2. **Desktop (Electron)** — MCP runs in the main process; renderer uses IPC (`electron/preload.cjs`). Handlers validate senders (`senderGuard.js`), never log LLM bodies, and enforce the same LLM path allowlist as `llm-proxy.js`.
3. **Persistence** — encrypted vault (`src/lib/vault/`, `vault-file-handler.js`), app data gzip (`app-data-handler.js`), under `~/.mcp-detective/` by default.

## Review goals (every slice)

You are reviewing **one vertical slice** of this repository with a **~16k-token context window**. Focus on **security faults** and **edge cases**, not style.

For this slice, assume all **tool names, descriptions, schemas, results, resource URIs/bodies, and prompt text from MCP servers are attacker-controlled**. The app's HTML CSP and `markdown.ts` / `InertHtmlPreview` are the main XSS backstops.

### Checklist (mark each item pass / fail / N/A)

- **Trust boundary** — What input is untrusted? What privileged action can it reach (spawn, fetch arbitrary URL, read/write files, IPC)?
- **Fail-closed** — Missing `Origin`/`Sec-Fetch-Site`, wrong `Host`, wrong content-type on dangerous endpoints, invalid IPC sender.
- **Secrets** — Credentials must not appear in logs, `protocolTrace`, edit forms (`secretFields.ts` / `SecretInput`), or exported JSON.
- **Injection** — HTML/markdown, JSON Schema forms, imported config files, URI templates.
- **Network / spawn** — URL allowlists (`llm-targets.js`, oauth targets), `insecureTls` scoped to one request/host, stdio `/start` not a simple CORS request without JSON body.
- **Concurrency / lifecycle** — Session cleanup, CLI vs desktop last-write-wins on disk, OAuth refresh races.
- **Browser vs Electron parity** — If behavior differs, is the weaker side documented and tested?

### Output format

1. **Findings** — severity (critical / high / medium / low), location, exploit or failure scenario, suggested fix.
2. **Missing tests** — unit (Vitest) or Playwright (`tests/release/` or `tests/electron/`) that would lock the fix.
3. **Open questions** — only if blocked on intent.

Do not refactor unless a finding requires it. Prefer pointing at existing tests that should have caught the issue.