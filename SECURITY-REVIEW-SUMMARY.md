# MCP Detective — security review follow-ups

Branch: `cursor/sec-fix-reverse-oauth-fd03` (from `cursor/security-review-fixes-fd03`).

## R25 — Reverse `serverId` spoof via request payload

**Reviewer claim (High):** A malicious MCP server could set `serverId` inside reverse-request JSON so the UI attributes sampling/elicitation to a different, trusted server.

**Verdict: FALSE POSITIVE (implementation already safe).**

At connect time, `mcp/sessions.js` and `src/lib/host/browser/mcpBrowser.ts` call `attachReverseRequestHandlers(client, serverId)`. Both `mcp/reverseHandlers.js` and `src/lib/mcpReverseHandlers.ts` pass that **closure-bound** `serverId` into `waitForReverseApproval` / `enqueueReverseRequest` and protocol trace recording. MCP `sampling/createMessage` and `elicitation/create` params are opaque to the host; any extra `serverId` field inside `params` is ignored for attribution.

**Evidence tests:** `mcp/reverseHandlers.test.js`, `src/lib/mcpReverseHandlers.test.ts`.

**UI hardening:** `ReverseRequestsPanel` shows **server display name and id** on each pending request so users can see which vault entry owns the session.

## R38 — OAuth proxy SSRF / evil `target`

OAuth token and discovery fetches go through `/__mcp_oauth` (browser) or main-process `requireAllowedOAuthTarget`. Non-allowlisted paths (e.g. `/mcp`, internal admin URLs) are rejected before `fetch`.

**Evidence tests:** `mcp-oauth-targets.test.js`, `tests/release/34-mcp-oauth.spec.ts` (same-origin fetch to evil target returns 400).