import { describe, expect, it } from 'vitest';
import type { LlmConfig, LlmRequest } from '../types';
import {
  MAX_STREAM_TOOL_ARGUMENTS_CHARS,
  openaiProvider,
  parseOpenAiToolArgs,
  toOpenAiMessages,
  tryParseOpenAiProviderError,
} from './openai';

const config: LlmConfig = {
  id: 'l1',
  label: 'Local',
  provider: 'openai',
  baseUrl: 'http://127.0.0.1:11434/v1',
  model: 'qwen3',
};

const request: LlmRequest = {
  config,
  system: 'you are a test',
  messages: [{ role: 'user', text: 'list my repos' }],
  tools: [
    {
      name: 'list_repos',
      description: 'lists repos',
      parameters: { type: 'object', properties: { limit: { type: 'number' } } },
    },
  ],
};

/** Feed a whole SSE body through the parser and return every event it produced. */
function runParser(body: string) {
  const parser = openaiProvider.createStreamParser();
  const events = [...parser.push(body), ...parser.end()];
  return events;
}

describe('toOpenAiMessages', () => {
  it('puts the system prompt first', () => {
    expect(toOpenAiMessages('sys', [])[0]).toEqual({ role: 'system', content: 'sys' });
  });

  it('serializes an assistant tool call using the name the model emitted', () => {
    const messages = toOpenAiMessages('sys', [
      {
        role: 'assistant',
        text: '',
        toolCalls: [
          { id: 'c1', llmName: 'list_repos', serverId: 's1', toolName: 'list_repos', args: { limit: 20 } },
        ],
      },
    ]);
    expect(messages[1]).toEqual({
      role: 'assistant',
      content: null,
      tool_calls: [
        {
          id: 'c1',
          type: 'function',
          function: { name: 'list_repos', arguments: '{"limit":20}' },
        },
      ],
    });
  });

  it('serializes a tool result against its call id', () => {
    const messages = toOpenAiMessages('sys', [
      { role: 'tool', text: '20 repos', toolCallId: 'c1' },
    ]);
    expect(messages[1]).toEqual({ role: 'tool', tool_call_id: 'c1', content: '20 repos' });
  });
});

describe('openaiProvider.buildRequest', () => {
  it('targets the chat completions endpoint', () => {
    expect(openaiProvider.buildRequest(request).url).toBe(
      'http://127.0.0.1:11434/v1/chat/completions',
    );
  });

  it('does not double slashes when the saved base URL has a trailing slash', () => {
    const trailing = {
      ...request,
      config: { ...config, baseUrl: 'http://127.0.0.1:11434/v1/' },
    };
    expect(openaiProvider.buildRequest(trailing).url).toBe(
      'http://127.0.0.1:11434/v1/chat/completions',
    );
  });

  it('omits Authorization when there is no key, for local models', () => {
    expect(openaiProvider.buildRequest(request).headers.Authorization).toBeUndefined();
  });

  it('sends a bearer token when a key is configured', () => {
    const withKey = { ...request, config: { ...config, apiKey: 'sk-test' } };
    expect(openaiProvider.buildRequest(withKey).headers.Authorization).toBe('Bearer sk-test');
  });

  it('merges extra headers', () => {
    const withHeaders = {
      ...request,
      config: { ...config, extraHeaders: { 'X-Trace': 'on' } },
    };
    expect(openaiProvider.buildRequest(withHeaders).headers['X-Trace']).toBe('on');
  });

  it('does not send an output token cap', () => {
    const body = openaiProvider.buildRequest(request).body as Record<string, unknown>;
    expect(body.max_tokens).toBeUndefined();
    expect(body.max_completion_tokens).toBeUndefined();
  });

  it('sends the tool catalog as function definitions', () => {
    const body = openaiProvider.buildRequest(request).body as Record<string, unknown>;
    expect(body.tools).toEqual([
      {
        type: 'function',
        function: {
          name: 'list_repos',
          description: 'lists repos',
          parameters: { type: 'object', properties: { limit: { type: 'number' } } },
        },
      },
    ]);
    expect(body.stream).toBe(true);
  });

  it('omits tools entirely when the catalog is empty', () => {
    const noTools = { ...request, tools: [] };
    const body = openaiProvider.buildRequest(noTools).body as Record<string, unknown>;
    expect(body.tools).toBeUndefined();
  });
});

describe('openaiProvider stream parsing', () => {
  it('emits text deltas and a final response', () => {
    const events = runParser(
      'data: {"choices":[{"delta":{"content":"Hel"}}]}\n' +
        'data: {"choices":[{"delta":{"content":"lo"}}]}\n' +
        'data: [DONE]\n',
    );
    expect(events).toEqual([
      { type: 'delta', text: 'Hel' },
      { type: 'delta', text: 'lo' },
      { type: 'final', response: { text: 'Hello', toolCalls: [] } },
    ]);
  });

  it('reassembles a tool call streamed across several chunks', () => {
    const events = runParser(
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"list_re"}}]}}]}\n' +
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"pos","arguments":"{\\"lim"}}]}}]}\n' +
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"it\\":20}"}}]}}]}\n' +
        'data: [DONE]\n',
    );
    expect(events.at(-1)).toEqual({
      type: 'final',
      response: { text: '', toolCalls: [{ id: 'c1', name: 'list_repos', args: { limit: 20 } }] },
    });
  });

  it('handles a line split across two push calls', () => {
    const parser = openaiProvider.createStreamParser();
    expect(parser.push('data: {"choices":[{"delta":{"con')).toEqual([]);
    expect(parser.push('tent":"hi"}}]}\n')).toEqual([{ type: 'delta', text: 'hi' }]);
  });

  it('emits a final event when the stream ends without [DONE]', () => {
    const events = runParser('data: {"choices":[{"delta":{"content":"hi"}}]}\n');
    expect(events.at(-1)).toEqual({ type: 'final', response: { text: 'hi', toolCalls: [] } });
  });

  it('does not emit a second final event after [DONE]', () => {
    const events = runParser('data: {"choices":[{"delta":{"content":"hi"}}]}\ndata: [DONE]\n');
    expect(events.filter((e) => e.type === 'final')).toHaveLength(1);
  });

  it('ignores unparseable payloads rather than throwing', () => {
    expect(() => runParser('data: {oh no\ndata: [DONE]\n')).not.toThrow();
  });

  it('emits an error when tool arguments are not valid JSON', () => {
    const events = runParser(
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"x","arguments":"{oops"}}]}}]}\n' +
        'data: [DONE]\n',
    );
    expect(events.at(-1)).toEqual({
      type: 'error',
      message: 'Tool call arguments were not valid JSON',
    });
  });

  it('surfaces a plain JSON error body instead of an empty success', () => {
    const events = runParser('{"error":{"message":"Rate limit exceeded"}}\n');
    expect(events).toEqual([{ type: 'error', message: 'Rate limit exceeded' }]);
  });

  it('rejects tool argument streams that exceed the size cap', () => {
    const parser = openaiProvider.createStreamParser();
    const piece = 'a'.repeat(4096);
    const line =
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"x","arguments":"' +
      piece +
      '"}}]}}]}\n';
    const pushes = Math.ceil(MAX_STREAM_TOOL_ARGUMENTS_CHARS / piece.length) + 1;
    let events: ReturnType<typeof parser.push> = [];
    for (let i = 0; i < pushes; i++) {
      events = parser.push(line);
      if (events.some((event) => event.type === 'error')) break;
    }
    expect(events.at(-1)).toEqual({
      type: 'error',
      message: 'Tool call arguments exceeded the size limit',
    });
  });

  it('does not emit incomplete tool calls missing a name', () => {
    const events = runParser(
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1"}]}}]}\n' + 'data: [DONE]\n',
    );
    expect(events.at(-1)).toEqual({
      type: 'final',
      response: { text: '', toolCalls: [] },
    });
  });
});

describe('parseOpenAiToolArgs', () => {
  it('parses a JSON object', () => {
    expect(parseOpenAiToolArgs('{"limit":20}')).toEqual({ limit: 20 });
  });

  it('throws on invalid JSON', () => {
    expect(() => parseOpenAiToolArgs('{nope')).toThrow(/not valid JSON/i);
  });
});

describe('tryParseOpenAiProviderError', () => {
  it('extracts the provider message', () => {
    expect(tryParseOpenAiProviderError('{"error":{"message":"nope"}}')).toBe('nope');
  });

  it('returns null for SSE payloads', () => {
    expect(tryParseOpenAiProviderError('data: {"choices":[]}')).toBeNull();
  });
});

describe('openaiProvider model listing', () => {
  it('targets the models endpoint', () => {
    expect(openaiProvider.modelsRequest(config).url).toBe('http://127.0.0.1:11434/v1/models');
  });

  it('does not double slashes on the models endpoint when the base has a trailing slash', () => {
    expect(openaiProvider.modelsRequest({ ...config, baseUrl: 'http://127.0.0.1:11434/v1/' }).url).toBe(
      'http://127.0.0.1:11434/v1/models',
    );
  });

  it('extracts model ids', () => {
    expect(openaiProvider.parseModels({ data: [{ id: 'a' }, { id: 'b' }] })).toEqual(['a', 'b']);
  });

  it('returns an empty list for an unexpected payload', () => {
    expect(openaiProvider.parseModels({ nope: true })).toEqual([]);
  });
});
