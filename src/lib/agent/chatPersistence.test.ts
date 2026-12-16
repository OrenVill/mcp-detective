import { describe, expect, test } from 'vitest';
import type { AgentMessage } from './types';
import {
  prepareAgentChatSlotsForAppData,
  redactAgentMessagesForPersistence,
} from './chatPersistence';

describe('chatPersistence', () => {
  test('redacts tool args and tool result text before app-data write', () => {
    const messages: AgentMessage[] = [
      { role: 'user', text: 'token sk-1234567890123456 please' },
      {
        role: 'assistant',
        text: '',
        toolCalls: [
          {
            id: 'c1',
            llmName: 'authy',
            serverId: 's1',
            toolName: 'authy',
            args: { apiKey: 'ghp_secretvalue123', query: 'ok' },
          },
        ],
      },
      {
        role: 'tool',
        toolCallId: 'c1',
        text: JSON.stringify({ refresh_token: 'rt-secret', ok: true }),
        isError: false,
      },
    ];
    const redacted = redactAgentMessagesForPersistence(messages);
    expect(redacted[0]!.text).toContain('[REDACTED]');
    expect(redacted[0]!.text).not.toContain('sk-1234567890123456');
    expect(redacted[1]!.toolCalls![0]!.args).toEqual({
      apiKey: '[REDACTED]',
      query: 'ok',
    });
    const toolText = redacted[2]!.text;
    expect(toolText).toContain('[REDACTED]');
    expect(toolText).not.toContain('rt-secret');
    expect(toolText).toContain('"ok":true');
  });

  test('prepareAgentChatSlotsForAppData redacts each slot messages only', () => {
    const slots = prepareAgentChatSlotsForAppData([
      {
        id: 'chat-slot-0',
        label: 'Chat 1',
        messages: [{ role: 'user', text: 'Bearer abcdefghijklmnop' }],
        activeConfigId: null,
        selectedServerIds: [],
        inputDraft: 'draft',
        updatedAt: 1,
      },
    ]);
    expect(slots[0]!.inputDraft).toBe('draft');
    expect(slots[0]!.messages[0]!.text).toContain('[REDACTED]');
  });
});