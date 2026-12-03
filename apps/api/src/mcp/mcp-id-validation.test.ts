import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SCOPE_PORTFOLIO_READ, SCOPE_PORTFOLIO_WRITE } from '../oauth/oauth.constants.js';
import { McpService } from './mcp.service.js';

/**
 * Ids are `uuid` columns. A malformed id must be rejected as invalid input before reaching the
 * services: in Postgres it would raise `22P02` and the host would only see "Internal error".
 */
function makeService() {
  const positions = { remove: vi.fn(), update: vi.fn(), combine: vi.fn() };
  const lots = { listByPosition: vi.fn(), create: vi.fn(), remove: vi.fn() };
  const valuation = { valuateOne: vi.fn() };
  const income = { update: vi.fn(), remove: vi.fn() };
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  const service = new McpService(
    positions as never,
    lots as never,
    valuation as never,
    {} as never,
    {} as never,
    {} as never,
    income as never,
    {} as never,
    audit as never,
  );
  return { service, services: [positions, lots, valuation, income] };
}

let client: Client | undefined;
afterEach(async () => {
  await client?.close();
  client = undefined;
});

const VALID = '3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b';

describe('MCP id parameters', () => {
  it.each([
    ['get_position', { id: 'p1' }],
    ['list_position_lots', { positionId: 'not-a-uuid' }],
    ['update_position', { id: '42', name: 'x' }],
    ['combine_position', { id: 'abc', quantity: 1, avgPrice: 1 }],
    ['delete_position', { id: "1' or '1'='1" }],
    ['add_position_lot', { positionId: 'x', kind: 'buy', quantity: 1, price: 1, tradedAt: '2025-01-01' }],
    ['delete_position_lot', { positionId: VALID, lotId: 'nope' }],
    ['update_income', { id: 'i1', gross: 10 }],
    ['delete_income', { id: 'i1' }],
  ])('%s rejects a malformed id as invalid input, without calling the services', async (name, args) => {
    const { service, services } = makeService();
    const server = service.createServer({
      userId: 'user-1',
      clientId: 'client-1',
      scopes: [SCOPE_PORTFOLIO_READ, SCOPE_PORTFOLIO_WRITE],
    });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: 'test', version: '1.0.0' });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const result = (await client.callTool({ name, arguments: args })) as CallToolResult;

    expect(result.isError).toBe(true);
    const text = JSON.stringify(result.content);
    expect(text).toMatch(/invalid/i);
    expect(text).not.toContain('Internal error');
    for (const doubles of services) {
      for (const method of Object.values(doubles)) expect(method).not.toHaveBeenCalled();
    }
  });
});
