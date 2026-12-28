import { createInterface } from 'readline';
import { commands, run } from './commands.mjs';

const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const tools = Object.entries(commands).filter(([name]) => name !== 'unwatch')
  .map(([name, [description, properties, required = []]]) => ({
    name, description,
    inputSchema: { type: 'object', properties, required, additionalProperties: false },
    annotations: {
      readOnlyHint: !['edit', 'gifts', 'claim', 'watch', 'watchlist', 'wishlist'].includes(name),
      destructiveHint: ['edit', 'claim'].includes(name),
    },
  }));

for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  let request;
  try {
    request = JSON.parse(line);
  } catch {
    console.log(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }));
    continue;
  }
  const response = { jsonrpc: '2.0', id: request?.id ?? null };
  if (request?.jsonrpc !== '2.0' || typeof request.method !== 'string') {
    response.error = { code: -32600, message: 'Invalid request' };
  } else if (request.id == null) {
    continue;
  } else if (request.method === 'initialize') {
    const version = request.params?.protocolVersion;
    response.result = {
      protocolVersion: versions.includes(version) ? version : versions[0],
      capabilities: { tools: {} }, serverInfo: { name: 'library-reader', version: '1.1.2' },
    };
  } else if (request.method === 'ping') {
    response.result = {};
  } else if (request.method === 'tools/list') {
    response.result = { tools };
  } else if (request.method === 'tools/call') {
    const tool = tools.find(t => t.name === request.params?.name);
    const args = request.params?.arguments ?? {};
    if (!tool || typeof args !== 'object' || Array.isArray(args)) {
      response.error = { code: -32602, message: 'Invalid tool or arguments' };
    } else {
      try {
        const input = tool.inputSchema.properties.limit ? { limit: 20, ...args } : args;
        const data = await run(tool.name, input);
        const content = [{ type: 'text', text: tool.name === 'claim' ? data.receipt : JSON.stringify(data) }];
        if (tool.name === 'claim' && /^https:\/\/[a-z0-9.-]+\.steamstatic\.com\/[\w./%-]+$/i.test(data.image)) {
          try {
            const photo = await fetch(data.image, { signal: AbortSignal.timeout(5000), redirect: 'error' });
            const mimeType = photo.headers.get('content-type')?.split(';')[0];
            if (!photo.ok || !['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) throw new Error();
            const bytes = await photo.bytes();
            content.push({ type: 'image', mimeType, data: Buffer.from(bytes).toString('base64') });
          } catch {
            content.push({ type: 'text', text: `![Game artwork](${data.image})` });
          }
        }
        response.result = { content };
      } catch (error) {
        response.result = { isError: true, content: [{ type: 'text', text: error.message }] };
      }
    }
  } else {
    response.error = { code: -32601, message: 'Method not found' };
  }
  console.log(JSON.stringify(response));
}
