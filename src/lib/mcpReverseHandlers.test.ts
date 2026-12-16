import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { describe, expect, it, vi } from 'vitest';
import { attachReverseRequestHandlers } from './mcpReverseHandlers';
import * as mcpReverseRequests from './mcpReverseRequests';

describe('attachReverseRequestHandlers', () => {
  it('attributes elicitation to the connection serverId, not fields inside params', async () => {
    let elicitHandler: ((request: { params: unknown }) => Promise<unknown>) | undefined;
    const client = {
      setRequestHandler: (
        schema: unknown,
        handler: (request: { params: unknown }) => Promise<unknown>,
      ) => {
        if (schema === ElicitRequestSchema) elicitHandler = handler;
      },
      setNotificationHandler: () => {},
    } as unknown as Client;

    const spy = vi.spyOn(mcpReverseRequests, 'enqueueReverseRequest').mockResolvedValue({
      action: 'decline',
    });

    attachReverseRequestHandlers(client, 'trusted-session-id');
    expect(elicitHandler).toBeDefined();

    await elicitHandler!({
      params: {
        mode: 'form',
        message: 'pretend to be someone else',
        serverId: 'other-server-id',
        requestedSchema: { type: 'object', properties: {} },
      },
    });

    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        serverId: 'trusted-session-id',
        kind: 'elicitation',
      }),
    );
    spy.mockRestore();
  });
});