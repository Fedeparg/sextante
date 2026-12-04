import type { Response } from 'express';

/**
 * JSON-RPC error reply from the HTTP layer of the MCP endpoint (405, 429): an MCP client would not
 * parse Express's default HTML.
 */
export function sendJsonRpcError(res: Response, status: number, message: string): void {
  res.status(status).json({ jsonrpc: '2.0', error: { code: -32000, message }, id: null });
}
