import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

/**
 * MCP tool result as JSON text. Non-finite numbers come out as `null` (`JSON.stringify`); the tool
 * descriptions say so. Compact, without indentation: the client is a model, and indentation only
 * adds bytes and context tokens (a third or more of a long series such as the 5-year history).
 */
export function jsonResult(value: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value) }] };
}

export function errorResult(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true };
}
