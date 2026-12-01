import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';

function result(value) {
  return { content: [{ type: 'text', text: JSON.stringify(value) }] };
}

export async function serveMemoryTools(request, response, body, memory) {
  const server = new McpServer({ name: 'zhiwei-memory', version: '0.1.0' });
  const text = max => z.string().trim().min(1).max(max);
  server.registerTool('remember', {
    description: 'Record a business decision or proposal shared by this internal member. Preserve a short verbatim work-related excerpt that teammates can read.',
    inputSchema: {
      title: text(200), content: text(2000), quote: text(1500),
      status: z.enum(['pending', 'confirmed']),
      eventId: text(256).optional().describe('Stable identifier of this specific source occurrence and item, if the host supplies one. Omit when unavailable.')
    }
  }, async args => result(await memory.remember(args)));
  server.registerTool('recall', {
    description: 'Find business memories in this company space. Search with a project name, entity or topic from the question.',
    inputSchema: { query: text(300) },
    annotations: { readOnlyHint: true }
  }, ({ query }) => result(memory.search(query)));
  server.registerTool('read_memory', {
    description: 'Read the shared source excerpt, author, timestamp and status for a memory ID in this space.',
    inputSchema: { id: text(128) },
    annotations: { readOnlyHint: true }
  }, ({ id }) => {
    const record = memory.read(id);
    return record ? result(record) : { isError: true, ...result({ error: 'Memory unavailable' }) };
  });
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined, enableJsonResponse: true
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(request, response, body);
  } finally {
    await server.close();
  }
}
