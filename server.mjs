import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { randomUUID, createHash } from 'node:crypto';
import { serveMemoryTools } from './memory-mcp.mjs';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { resolve } from 'node:path';

const roles = ['customer', 'fde', 'partner', 'admin'];
const accounts = JSON.parse(process.env.ACCOUNTS ?? '[]');
if (!Array.isArray(accounts) || !accounts.length || accounts.some(account =>
  typeof account.token !== 'string' || account.token.length < 24 ||
  !roles.includes(account.role) || !Array.isArray(account.spaces) ||
  account.spaces.some(space => typeof space !== 'string' || !/^[a-z0-9-]+$/.test(space))
) || new Set(accounts.map(account => account.token)).size !== accounts.length) {
  throw new Error('Configure ACCOUNTS with unique tokens, roles and space IDs.');
}

const directory = resolve(process.env.DATA_DIR ?? 'data');
await mkdir(directory, { recursive: true });
const database = resolve(directory, 'records.json');
let records;
try {
  records = JSON.parse(await readFile(database, 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  records = [];
}

const cujFields = ['journey', 'actor', 'trigger', 'input', 'process', 'decision',
  'output', 'painPoint', 'opportunity', 'kpi'];
const fields = { projects: ['name', 'goal'], journeys: cujFields, context: ['title', 'content'] };
const memoryStates = ['pending', 'confirmed'];
let writes = Promise.resolve();

function searchTerms(value) {
  const words = value.normalize('NFKC').toLowerCase().match(/\p{Script=Han}|[\p{L}\p{N}]+/gu);
  return [...new Set(words ?? [])];
}

function searchRecords(visible, query) {
  const terms = searchTerms(query.slice(0, 300));
  const matches = visible.map(record => {
    const content = new Set(searchTerms([record.title, record.content, record.quote].join(' ')));
    const score = terms.filter(term => content.has(term)).length;
    return { record, score };
  });
  return matches.filter(match => match.score > 0)
    .sort((left, right) => right.score - left.score ||
      (right.record.createdAt ?? '').localeCompare(left.record.createdAt ?? ''))
    .slice(0, 10).map(match => match.record);
}

function insert(record) {
  const operation = writes.then(async () => {
    const existing = records.find(item => item.id === record.id);
    if (existing) return existing;
    const next = [...records, record];
    const temporary = resolve(directory, randomUUID() + '.tmp');
    await writeFile(temporary, JSON.stringify(next, null, 2));
    await rename(temporary, database);
    records = next;
    return record;
  });
  writes = operation.catch(() => {});
  return operation;
}

async function readBody(request) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > 65536) {
      request.resume();
      return undefined;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return undefined;
  }
}

createServer(async (request, response) => {
  const send = (status, value) => {
    response.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    });
    response.end(JSON.stringify(value));
  };

  try {
    const token = Buffer.from((request.headers.authorization ?? '').match(/^Bearer (.+)$/i)?.[1] ?? '');
    const account = accounts.find(candidate => {
      const expected = Buffer.from(candidate.token);
      return expected.length === token.length && timingSafeEqual(expected, token);
    });
    if (!account) return send(401, { error: 'Authentication required' });

    const url = new URL(request.url ?? '/', 'http://localhost');
    const path = url.pathname;
    if (request.method === 'GET' && path === '/spaces') {
      return send(200, { role: account.role, spaces: account.spaces });
    }
    const route = path.match(/^\/spaces\/([a-z0-9-]+)\/(projects|journeys|context|mcp)$/);
    if (!route || !account.spaces.includes(route[1])) {
      return send(404, { error: 'Resource not found' });
    }

    const [, space, collection] = route;
    if (['mcp', 'context'].includes(collection) && account.role === 'customer') {
      return send(404, { error: 'Resource not found' });
    }
    if (collection === 'mcp') {
      if (request.headers.origin) return send(403, { error: 'Desktop clients only' });
      if (request.method !== 'POST') return send(405, { error: 'Method not allowed' });
      const body = await readBody(request);
      if (!body) return send(400, { error: 'Invalid MCP request' });
      const inSpace = item => item.collection === 'context' && item.space === space;
      return await serveMemoryTools(request, response, body, {
        search: query => searchRecords(records.filter(inSpace), query),
        read: id => records.find(item => inSpace(item) && item.id === id),
        remember: ({ title, content, quote, status, eventId }) => {
          // Only an occurrence identifier can distinguish a retry from a later reaffirmation.
          const id = eventId ? createHash('sha256').update(JSON.stringify([
            'memory', space, account.id ?? account.token, eventId
          ])).digest('hex') : randomUUID();
          return insert({ id, space, collection: 'context', visibility: 'internal',
            title, content, quote, status, author: account.name ?? account.role,
            createdAt: new Date().toISOString(), source: id });
        }
      });
    }
    if (request.method === 'GET') {
      const visible = records.filter(record => record.space === space &&
        record.collection === collection &&
        (account.role !== 'customer' || record.visibility === 'customer'));
      const query = url.searchParams.get('q');
      if (collection !== 'context' || !query?.trim()) return send(200, visible);
      return send(200, searchRecords(visible, query));
    }
    if (request.method !== 'POST') return send(405, { error: 'Method not allowed' });
    if (!['fde', 'admin'].includes(account.role) && !(collection === 'context' && account.role === 'partner')) return send(403, { error: 'Write forbidden' });

    const body = await readBody(request);
    const required = fields[collection];
    if (!body || required.some(key => typeof body[key] !== 'string' || !body[key].trim()) ||
      !['internal', 'customer'].includes(body.visibility ?? 'internal') ||
      (collection === 'context' && body.visibility === 'customer')) {
      return send(400, { error: 'Invalid record', required });
    }
    const attributes = Object.fromEntries(required.map(key => [key, body[key].trim()]));
    const record = { id: randomUUID(), space, collection, visibility: body.visibility ?? 'internal', ...attributes };
    if (collection === 'context') {
      if (body.status !== undefined && !memoryStates.includes(body.status)) {
        return send(400, { error: 'Invalid memory status' });
      }
      if (body.source !== undefined && (typeof body.source !== 'string' || !body.source.trim())) {
        return send(400, { error: 'Invalid memory source' });
      }
      record.createdAt = new Date().toISOString();
      record.author = account.name ?? account.role;
      record.status = body.status ?? 'pending';
      record.source = body.source?.trim() ?? record.id;
    }
    await insert(record);
    return send(201, record);
  } catch (error) {
    console.error(error);
    return send(500, { error: 'Internal server error' });
  }
}).listen(Number(process.env.PORT ?? 3000), '127.0.0.1', function () {
  console.log(`Zhiwei Memory listening on http://127.0.0.1:${this.address().port}`);
});

