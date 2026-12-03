import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SCOPE_PORTFOLIO_READ } from '../oauth/oauth.constants.js';
import { McpService } from './mcp.service.js';

/**
 * MCP tools translate Postgres errors like the REST filter (`ErrorTranslationFilter`): a unique
 * race or a deadlock is a meaningful answer for the host, not an opaque "Internal error".
 */

/** Postgres error as Drizzle throws it: the SQLSTATE lives on the wrapped driver error. */
function drizzleError(code: string, constraint?: string): Error {
  return new Error('Failed query: insert into "positions" … params: secreto', {
    cause: { code, constraint_name: constraint },
  });
}

let client: Client | undefined;
afterEach(async () => {
  await client?.close();
  client = undefined;
});

async function breakdownFailingWith(error: Error): Promise<{ text: string; isError: boolean | undefined }> {
  const valuation = { breakdown: vi.fn().mockRejectedValue(error) };
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  const n = {} as never;
  const service = new McpService(n, n, valuation as never, n, n, n, n, n, audit as never);
  const server = service.createServer({ userId: 'user-1', clientId: 'client-1', scopes: [SCOPE_PORTFOLIO_READ] });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'test', version: '1.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  const result = (await client.callTool({
    name: 'get_portfolio_breakdown',
    arguments: { groupBy: 'broker' },
  })) as CallToolResult;
  return { text: JSON.stringify(result.content), isError: result.isError };
}

describe('ToolRunner error translation (REST parity)', () => {
  it.each([
    ['23505', undefined, 'El recurso ya existe (CONFLICT)'],
    ['23503', 'position_lots_position_id_positions_id_fk', 'El recurso relacionado ya no existe (CONFLICT)'],
    ['23503', 'positions_user_id_users_id_fk', 'La sesión ya no es válida; vuelve a iniciar sesión'],
    ['22003', undefined, 'Un importe no cabe en el rango admitido (OUT_OF_RANGE)'],
    ['40001', undefined, 'Operación concurrente; vuelve a intentarlo'],
    ['40P01', undefined, 'Operación concurrente; vuelve a intentarlo'],
  ])('translates SQLSTATE %s (%s) like REST', async (code, constraint, message) => {
    const { text, isError } = await breakdownFailingWith(drizzleError(code, constraint));

    expect(isError).toBe(true);
    expect(text).toContain(message);
    expect(text).not.toContain('Internal error');
    expect(text).not.toContain('secreto');
  });

  it('keeps an untranslated Postgres error opaque, with only a reference', async () => {
    const { text, isError } = await breakdownFailingWith(drizzleError('42P01'));

    expect(isError).toBe(true);
    expect(text).toMatch(/Internal error while running the operation \(ref\. [0-9a-f-]{36}\)/);
    expect(text).not.toContain('secreto');
  });
});
