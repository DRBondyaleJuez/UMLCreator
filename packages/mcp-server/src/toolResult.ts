/** Shapes for tool results, shared by the local and the remote server. */
import { AgentError } from '@diagram/core';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

export function json(value: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] };
}

/** Runs a tool body; AgentErrors become a tool error the model can read and act on. */
export async function guarded(body: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await body();
  } catch (error) {
    if (error instanceof AgentError) {
      return {
        isError: true,
        content: [
          { type: 'text', text: JSON.stringify({ error: error.message, fix: error.fix }, null, 2) },
        ],
      };
    }
    throw error;
  }
}

export type Guard = typeof guarded;
