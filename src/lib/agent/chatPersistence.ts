import type { AgentChatSlotPersisted } from './chatSessions';
import type { AgentMessage } from './types';
import { redactSensitiveValue, scrubTextSecrets } from './sensitiveRedaction';

function redactToolResultText(text: string): string {
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      return JSON.stringify(redactSensitiveValue(parsed));
    } catch {
      /* not JSON */
    }
  }
  return scrubTextSecrets(text);
}

/** Redact secrets before writing Agent Chat transcripts to app data (gzipped, not vault-encrypted). */
export function redactAgentMessageForPersistence(message: AgentMessage): AgentMessage {
  if (message.role === 'user') {
    return { ...message, text: scrubTextSecrets(message.text) };
  }
  if (message.role === 'tool') {
    return { ...message, text: redactToolResultText(message.text) };
  }
  const text = scrubTextSecrets(message.text);
  const toolCalls = message.toolCalls?.map((call) => ({
    ...call,
    args: redactSensitiveValue(call.args) as Record<string, unknown>,
  }));
  return {
    ...message,
    text,
    ...(toolCalls ? { toolCalls } : {}),
  };
}

export function redactAgentMessagesForPersistence(messages: AgentMessage[]): AgentMessage[] {
  return messages.map(redactAgentMessageForPersistence);
}

export function prepareAgentChatSlotsForAppData(
  slots: AgentChatSlotPersisted[],
): AgentChatSlotPersisted[] {
  return slots.map((slot) => ({
    ...slot,
    messages: redactAgentMessagesForPersistence(slot.messages),
  }));
}