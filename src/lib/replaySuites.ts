import { redactSensitiveValue } from './agent/sensitiveRedaction';
import type { ToolResult } from '../types';
import { diffValues, type ProtocolDiffEntry } from './protocolDiff';
import type { ProtocolTraceEvent } from './protocolTrace';
import { findUnsafeImportKeyPath, unsafeImportKeyMessage } from './jsonImportGuards';

export interface ReplayCase {
  id: string;
  serverId: string;
  serverName?: string;
  toolName: string;
  args: Record<string, unknown>;
  expectedStatus: 'ok';
  expectedResult: unknown;
  expectedDurationMs?: number;
}

export interface ReplaySuite {
  id: string;
  name: string;
  createdAt: number;
  cases: ReplayCase[];
}

export interface ReplayCallOutcome {
  status: 'ok' | 'error';
  result?: ToolResult | unknown;
  error?: string;
  durationMs?: number;
}

export interface ReplayCaseResult {
  caseId: string;
  status: 'pass' | 'fail';
  durationMs?: number;
  result?: unknown;
  error?: string;
  differences: ProtocolDiffEntry[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const SENSITIVE_EXPORT_KEY = /key|token|secret|password|passwd|credential|auth|bearer|api[-_]?key/i;

function redactExportValue(value: unknown, key?: string): unknown {
  if (key && SENSITIVE_EXPORT_KEY.test(key)) return '[REDACTED]';
  if (Array.isArray(value)) return value.map((item) => redactExportValue(item));
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, child] of Object.entries(value)) {
      out[k] = redactExportValue(child, k);
    }
    return out;
  }
  return value;
}

export function redactReplayCaseForExport(testCase: ReplayCase): ReplayCase {
  return {
    ...testCase,
    args: redactExportValue(testCase.args) as Record<string, unknown>,
    expectedResult: redactExportValue(testCase.expectedResult),
  };
}

export function redactReplaySuiteForExport(suite: ReplaySuite): ReplaySuite {
  return {
    ...suite,
    cases: suite.cases.map(redactReplayCaseForExport),
  };
}

function isReplayCase(value: unknown): value is ReplayCase {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.serverId === 'string' &&
    typeof value.toolName === 'string' &&
    value.expectedStatus === 'ok' &&
    isRecord(value.args)
  );
}

function isReplaySuite(value: unknown): value is ReplaySuite {
  if (!isRecord(value)) return false;
  if (typeof value.id !== 'string' || typeof value.name !== 'string') return false;
  if (!Array.isArray(value.cases)) return false;
  return value.cases.every(isReplayCase);
}

export function parseReplaySuiteJson(
  text: string,
): { ok: true; suite: ReplaySuite } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid JSON',
    };
  }

  const unsafePath = findUnsafeImportKeyPath(parsed);
  if (unsafePath) {
    return { ok: false, error: unsafeImportKeyMessage(unsafePath) };
  }

  if (!isReplaySuite(parsed)) {
    return { ok: false, error: 'Invalid replay suite JSON' };
  }

  return { ok: true, suite: parsed };
}

export function buildReplayCaseFromTrace(
  trace: ProtocolTraceEvent,
  serverName?: string,
): ReplayCase | null {
  if (trace.method !== 'tools/call' || trace.status !== 'ok') return null;
  if (!isRecord(trace.params)) return null;

  const toolName = trace.params.name;
  const args = trace.params.arguments;
  if (typeof toolName !== 'string' || !isRecord(args)) return null;

  return {
    id: trace.id,
    serverId: trace.serverId,
    serverName,
    toolName,
    args: redactSensitiveValue(args) as Record<string, unknown>,
    expectedStatus: 'ok',
    expectedResult: redactSensitiveValue(trace.result),
    expectedDurationMs: trace.durationMs,
  };
}

export function evaluateReplayCase(
  testCase: ReplayCase,
  outcome: ReplayCallOutcome,
): ReplayCaseResult {
  const differences: ProtocolDiffEntry[] = [];

  differences.push(...diffValues(testCase.expectedStatus, outcome.status, 'status'));
  differences.push(...diffValues(testCase.expectedResult, outcome.result, 'result'));

  if (
    testCase.expectedDurationMs !== undefined &&
    outcome.durationMs !== undefined &&
    outcome.durationMs > Math.ceil(testCase.expectedDurationMs * 1.25)
  ) {
    differences.push(...diffValues(testCase.expectedDurationMs, outcome.durationMs, 'durationMs'));
  }

  if (outcome.error !== undefined) {
    differences.push(...diffValues(undefined, outcome.error, 'error'));
  }

  return {
    caseId: testCase.id,
    status: differences.length === 0 ? 'pass' : 'fail',
    durationMs: outcome.durationMs,
    result: outcome.result,
    error: outcome.error,
    differences,
  };
}

export async function runReplaySuite(
  suite: ReplaySuite,
  call: (testCase: ReplayCase) => Promise<ReplayCallOutcome>,
): Promise<ReplayCaseResult[]> {
  const results: ReplayCaseResult[] = [];

  for (const testCase of suite.cases) {
    try {
      const outcome = await call(testCase);
      results.push(evaluateReplayCase(testCase, outcome));
    } catch (error) {
      results.push(
        evaluateReplayCase(testCase, {
          status: 'error',
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    }
  }

  return results;
}
