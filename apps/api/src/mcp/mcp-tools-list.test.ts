import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { expect, it } from 'vitest';

import { McpService } from './mcp.service.js';

/**
 * Pins the full `tools/list` the host sees (names, titles, descriptions, input schemas and
 * annotations, in order): they are the contract with the LLM, so a refactor must not change them
 * silently. A deliberate change regenerates the file with `vitest -u` and shows up in review.
 */
it('lists the MCP tools exactly as pinned', async () => {
  const none = {} as never;
  const service = new McpService(none, none, none, none, none, none, none, none, none);
  const server = service.createServer({ userId: 'user-1', clientId: 'client-1', scopes: [] });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '1.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  const { tools } = await client.listTools();
  await client.close();

  await expect(JSON.stringify(tools, null, 2)).toMatchFileSnapshot('./__snapshots__/tools-list.json');
});
