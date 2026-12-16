import type {
  AgentMessage,
  LlmConfig,
  LlmRequest,
  LlmStreamEvent,
  RawToolCall,
} from '../types';
import { joinBaseUrl } from '../normalizeBaseUrl';
import type { LlmProvider, LlmStreamParser, ProviderHttpRequest } from './types';

/** OpenAI-style tool argument payloads streamed via deltas; capped to limit memory abuse. */
export const MAX_STREAM_TOOL_ARGUMENTS_CHARS = 256 * 1024;

interface OpenAiToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

interface OpenAiMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: OpenAiToolCall[];
  tool_call_id?: string;
}

export function toOpenAiMessages(system: string, messages: AgentMessage[]): OpenAiMessage[] {
  const out: OpenAiMessage[] = [{ role: 'system', content: system }];
  for (const message of messages) {
    if (message.role === 'user') {
      out.push({ role: 'user', content: message.text });
      continue;
    }
    if (message.role === 'tool') {
      out.push({
        role: 'tool',
        tool_call_id: message.toolCallId ?? '',
        content: message.text,
      });
      continue;
    }
    const assistant: OpenAiMessage = { role: 'assistant', content: message.text || null };
    if (message.toolCalls && message.toolCalls.length > 0) {
      assistant.tool_calls = message.toolCalls.map((call) => ({
        id: call.id,
        type: 'function' as const,
        // The name the model emitted, not our resolved MCP tool name.
        function: { name: call.llmName, arguments: JSON.stringify(call.args) },
      }));
    }
    out.push(assistant);
  }
  return out;
}

export function parseOpenAiToolArgs(raw: string): Record<string, unknown> {
  if (!raw.trim()) return {};
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch (err) {
    if (err instanceof SyntaxError) {
      throw new Error('Tool call arguments were not valid JSON', { cause: err });
    }
    throw err;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Tool call arguments must be a JSON object');
  }
  return value as Record<string, unknown>;
}

function streamError(message: string): LlmStreamEvent[] {
  return [{ type: 'error', message }];
}

/** Plain JSON error bodies some proxies return instead of SSE. */
export function tryParseOpenAiProviderError(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(trimmed) as { error?: { message?: unknown } };
    const message = parsed.error?.message;
    if (typeof message === 'string' && message.length > 0) return message;
    if (parsed.error) return 'The LLM provider returned an error';
  } catch {
    return null;
  }
  return null;
}

function authHeaders(config: LlmConfig): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;
  return { ...headers, ...(config.extraHeaders ?? {}) };
}

function createParser(): LlmStreamParser {
  let buffer = '';
  let text = '';
  let finished = false;
  const calls = new Map<number, { id: string; name: string; args: string }>();

  function finalEvent(): LlmStreamEvent {
    const toolCalls: RawToolCall[] = [...calls.entries()]
      .sort((a, b) => a[0] - b[0])
      .filter(([, call]) => call.id && call.name)
      .map(([index, call]) => ({
        id: call.id || `call_${index}`,
        name: call.name,
        args: parseOpenAiToolArgs(call.args),
      }));
    return { type: 'final', response: { text, toolCalls } };
  }

  function handlePayload(raw: string): LlmStreamEvent[] {
    if (raw === '[DONE]') {
      finished = true;
      try {
        return [finalEvent()];
      } catch (err) {
        return streamError(err instanceof Error ? err.message : 'Invalid tool call stream');
      }
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
    const delta = (parsed as { choices?: { delta?: Record<string, unknown> }[] })?.choices?.[0]
      ?.delta;
    if (!delta) return [];

    const events: LlmStreamEvent[] = [];
    if (typeof delta.content === 'string' && delta.content.length > 0) {
      text += delta.content;
      events.push({ type: 'delta', text: delta.content });
    }

    const fragments = Array.isArray(delta.tool_calls) ? delta.tool_calls : [];
    for (const fragment of fragments as {
      index?: number;
      id?: string;
      function?: { name?: string; arguments?: string };
    }[]) {
      const index = typeof fragment.index === 'number' ? fragment.index : 0;
      const entry = calls.get(index) ?? { id: '', name: '', args: '' };
      if (fragment.id) entry.id = fragment.id;
      if (fragment.function?.name) entry.name += fragment.function.name;
      if (fragment.function?.arguments) {
        const nextLen = entry.args.length + fragment.function.arguments.length;
        if (nextLen > MAX_STREAM_TOOL_ARGUMENTS_CHARS) {
          finished = true;
          return streamError('Tool call arguments exceeded the size limit');
        }
        entry.args += fragment.function.arguments;
      }
      calls.set(index, entry);
    }
    return events;
  }

  return {
    push(chunk: string): LlmStreamEvent[] {
      buffer += chunk;
      const events: LlmStreamEvent[] = [];
      for (;;) {
        const newline = buffer.indexOf('\n');
        if (newline === -1) break;
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line) continue;
        if (!line.startsWith('data:')) {
          const providerError = tryParseOpenAiProviderError(line);
          if (providerError) {
            finished = true;
            return streamError(providerError);
          }
          continue;
        }
        events.push(...handlePayload(line.slice(5).trim()));
        const terminal = events.find((event) => event.type === 'error');
        if (terminal?.type === 'error') {
          finished = true;
          return events.slice(events.indexOf(terminal));
        }
      }
      return events;
    },
    end(): LlmStreamEvent[] {
      if (finished) return [];
      const tail = buffer.trim();
      buffer = '';
      if (tail) {
        if (tail.startsWith('data:')) {
          const fromLine = handlePayload(tail.slice(5).trim());
          if (fromLine.at(-1)?.type === 'error') return fromLine;
        } else {
          const providerError = tryParseOpenAiProviderError(tail);
          if (providerError) {
            finished = true;
            return streamError(providerError);
          }
        }
      }
      try {
        return [finalEvent()];
      } catch (err) {
        return streamError(err instanceof Error ? err.message : 'Invalid tool call stream');
      }
    },
  };
}

export const openaiProvider: LlmProvider = {
  id: 'openai',

  buildRequest(req: LlmRequest): ProviderHttpRequest {
    const body: Record<string, unknown> = {
      model: req.config.model,
      messages: toOpenAiMessages(req.system, req.messages),
      stream: true,
    };
    if (req.tools.length > 0) {
      body.tools = req.tools.map((tool) => ({
        type: 'function',
        function: {
          name: tool.name,
          description: tool.description,
          parameters: tool.parameters,
        },
      }));
    }
    return {
      url: joinBaseUrl(req.config.baseUrl, '/chat/completions'),
      headers: authHeaders(req.config),
      body,
    };
  },

  createStreamParser: createParser,

  modelsRequest(config: LlmConfig) {
    return { url: joinBaseUrl(config.baseUrl, '/models'), headers: authHeaders(config) };
  },

  parseModels(payload: unknown): string[] {
    const data = (payload as { data?: unknown })?.data;
    if (!Array.isArray(data)) return [];
    return data
      .map((entry) => (entry as { id?: unknown })?.id)
      .filter((id): id is string => typeof id === 'string');
  },
};