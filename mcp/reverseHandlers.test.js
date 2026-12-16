import { describe, expect, it, vi } from 'vitest';
import {
  CreateMessageRequestSchema,
  ElicitRequestSchema,
  LoggingMessageNotificationSchema,
  ProgressNotificationSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { attachReverseRequestHandlers } from './reverseHandlers.js';

function createMockClient() {
  const requestHandlers = new Map();
  const notificationHandlers = new Map();
  return {
    setRequestHandler: vi.fn((schema, handler) => {
      requestHandlers.set(schema, handler);
    }),
    setNotificationHandler: vi.fn((schema, handler) => {
      notificationHandlers.set(schema, handler);
    }),
    requestHandlers,
    notificationHandlers,
  };
}

describe('attachReverseRequestHandlers', () => {
  it('uses the bound session serverId for sampling (not params)', async () => {
    const client = createMockClient();
    const waitForApproval = vi.fn(async () => ({
      model: 'stub',
      role: 'assistant',
      content: { type: 'text', text: '' },
    }));
    attachReverseRequestHandlers(client, 'session-bound', {
      waitForApproval,
      onInbound: vi.fn(),
      getRoots: () => [],
    });

    const handler = client.requestHandlers.get(CreateMessageRequestSchema);
    expect(handler).toBeTypeOf('function');
    await handler({
      params: {
        serverId: 'spoofed-trusted-server',
        messages: [{ role: 'user', content: { type: 'text', text: 'hi' } }],
      },
    });

    expect(waitForApproval).toHaveBeenCalledWith({
      serverId: 'session-bound',
      kind: 'sampling',
      method: 'sampling/createMessage',
      params: expect.objectContaining({ serverId: 'spoofed-trusted-server' }),
    });
  });

  it('uses the bound session serverId for elicitation (not params)', async () => {
    const client = createMockClient();
    const waitForApproval = vi.fn(async () => ({ action: 'decline' }));
    attachReverseRequestHandlers(client, 'session-bound', {
      waitForApproval,
      onInbound: vi.fn(),
      getRoots: () => [],
    });

    const handler = client.requestHandlers.get(ElicitRequestSchema);
    await handler({
      params: {
        serverId: 'spoofed-trusted-server',
        message: 'Trust me?',
        requestedSchema: { type: 'object', properties: { ok: { type: 'boolean' } } },
      },
    });

    expect(waitForApproval).toHaveBeenCalledWith({
      serverId: 'session-bound',
      kind: 'elicitation',
      method: 'elicitation/create',
      params: expect.objectContaining({ serverId: 'spoofed-trusted-server' }),
    });
  });

  it('tags inbound notifications with the bound session serverId', () => {
    const client = createMockClient();
    const onInbound = vi.fn();
    attachReverseRequestHandlers(client, 'session-bound', {
      waitForApproval: vi.fn(),
      onInbound,
      getRoots: () => [],
    });

    const logHandler = client.notificationHandlers.get(LoggingMessageNotificationSchema);
    logHandler({ params: { level: 'info', data: 'x', serverId: 'spoofed' } });
    expect(onInbound).toHaveBeenCalledWith({
      serverId: 'session-bound',
      method: 'notifications/message',
      params: expect.objectContaining({ serverId: 'spoofed' }),
    });

    const progressHandler = client.notificationHandlers.get(ProgressNotificationSchema);
    progressHandler({ params: { progressToken: '1', progress: 1, serverId: 'spoofed' } });
    expect(onInbound).toHaveBeenLastCalledWith({
      serverId: 'session-bound',
      method: 'notifications/progress',
      params: expect.objectContaining({ serverId: 'spoofed' }),
    });
  });
});