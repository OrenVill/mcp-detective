# Project context for local review

## What this is

(2–3 paragraphs: product purpose, main runtime surfaces, who uses it.)

## Trust boundaries

(List: network listeners, auth, IPC, subprocesses, filesystem, secrets store.)

## Untrusted input

(What data must be treated as attacker-controlled?)

## Checklist (every slice)

- Trust boundary — what can untrusted input reach?
- Fail-closed — missing validation, wrong defaults
- Secrets — logs, forms, exports
- Injection — HTML, SQL, command, deserialization
- Concurrency — races, cleanup, TOCTOU

## Output format

1. **Findings** — severity, location, scenario, fix
2. **Missing tests** — path to test file that should lock the behavior
3. **Open questions** — only if blocked on intent