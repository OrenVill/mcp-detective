import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  CreateMessageRequestSchema,
  ElicitRequestSchema,
  LoggingMessageNotificationSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { attachReverseRequestHandlers } from './mcpReverseHandlers';

const enqueueReverseRequest = vi.fn(async () => ({ action: 'decline' as const }));
const recordInboundProtocolTrace = vi.fn();

vi.mock('./mcpReverseRequests', () => ({
  enqueueReverseRequest: (...args: unknown[]) => enqueueReverseRequest(...args),
}));

vi.mock('./mcpRoots', () => ({
  listMcpRoots: () => [],
}));

vi.mock('./protocolTrace', () => ({
  recordInboundProtocolTrace: (...args: unknown[]) => recordInboundProtocolTrace(...args),
}));

function createMockClient() {
  const requestHandlers = new Map<unknown, (req: { params: Record<string, unknown> }) => unknown>();
  const notificationHandlers = new Map<
    unknown,
    (notification: { params: Record<string, unknown> }) => void
  >();
  return {
    setRequestHandler: vi.fn((schema: unknown, handler: (req: { params: Record<string, unknown> }) => unknown) => {
      requestHandlers.set(schema, handler);
    }),
    setNotificationHandler: vi.fn(
      (schema: unknown, handler: (notification: { params: Record<string, unknown> }) => void) => {
        notificationHandlers.set(schema, handler);
      },
    ),
    requestHandlers,
    notificationHandlers,
  };
}

describe('attachReverseRequestHandlers (renderer)', () => {
  beforeEach(() => {
    enqueueReverseRequest.mockClear();
    recordInboundProtocolTrace.mockClear();
  });

  it('binds serverId from the session, not spoofed params', async () => {
    const client = createMockClient();
    attachReverseRequestHandlers(client as never, 'renderer-session');

    const sampling = client.requestHandlers.get(CreateMessageRequestSchema)!;
    await sampling({
      params: { serverId: 'other-server', messages: [] },
    });

    expect(enqueueReverseRequest).toHaveBeenCalledWith({
      serverId: 'renderer-session',
      kind: 'sampling',
      method: 'sampling/createMessage',
      params: expect.objectContaining({ serverId: 'other-server' }),
    });
    expect(recordInboundProtocolTrace).toHaveBeenCalledWith({
      serverId: 'renderer-session',
      method: 'sampling/createMessage',
      params: expect.objectContaining({ serverId: 'other-server' }),
    });

    const elicitation = client.requestHandlers.get(ElicitRequestSchema)!;
    await elicitation({
      params: {
        serverId: 'other-server',
        message: 'ok?',
        requestedSchema: { type: 'object', properties: {} },
      },
    });

    expect(enqueueReverseRequest).toHaveBeenLastCalledWith({
      serverId: 'renderer-session',
      kind: 'elicitation',
      method: 'elicitation/create',
      params: expect.objectContaining({ serverId: 'other-server' }),
    });

    const log = client.notificationHandlers.get(LoggingMessageNotificationSchema)!;
    log({ params: { level: 'info', data: 'x', serverId: 'other-server' } });
    expect(recordInboundProtocolTrace).toHaveBeenLastCalledWith({
      serverId: 'renderer-session',
      method: 'notifications/message',
      params: expect.objectContaining({ serverId: 'other-server' }),
    });
  });
});