import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

test('two independent MCP clients share an attributed decision and supporting excerpt', { timeout: 20000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'zhiwei-test-'));
  const accounts = ['甲', '乙', '客户', '其他空间'].map((name, index) => ({
    name, role: index === 2 ? 'customer' : 'partner', token: randomUUID(),
    spaces: [index === 3 ? 'other' : 'leadership']
  }));
  const server = spawn(process.execPath, ['server.mjs'], {
    env: { ...process.env, PORT: '0', DATA_DIR: directory, ACCOUNTS: JSON.stringify(accounts) },
    stdio: ['ignore', 'pipe', 'inherit']
  });
  const exited = once(server, 'exit');
  const clients = [];
  t.after(async () => {
    for (const client of clients) await client.close();
    server.kill();
    await exited;
    await rm(directory, { recursive: true, force: true });
  });
  const [line] = await Promise.race([
    once(server.stdout, 'data'), exited.then(() => { throw Error('Server exited before listening'); })
  ]);
  const origin = String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  const endpoint = new URL('/spaces/leadership/mcp', origin);
  async function connect(account) {
    const client = new Client({ name: 'desktop-acceptance', version: '1.0' });
    clients.push(client);
    await client.connect(new StreamableHTTPClientTransport(endpoint, {
      requestInit: { headers: { Authorization: 'Bearer ' + account.token } }
    }));
    return client;
  }
  const writer = await connect(accounts[0]);
  const reader = await connect(accounts[1]);
  async function call(client, name, args) {
    const result = await client.callTool({ name, arguments: args });
    assert.ok(!result.isError, result.content[0]?.text);
    return JSON.parse(result.content[0].text);
  }
  const args = {
    title: '门厂交付范围', content: '三张样图审核后才可排产。',
    quote: '门厂项目 FEN751 定了，先做三张样图，技术审核通过后再排批量生产。', status: 'confirmed',
    eventId: 'test-chat-1/turn-2/decision-1'
  };
  const saved = await call(writer, 'remember', args);
  const matches = await call(reader, 'recall', { query: '门厂这单能开始量产了吗' });
  assert.deepEqual(matches.map(entry => entry.id), [saved.id]);
  const citation = await call(reader, 'read_memory', { id: saved.id });
  assert.equal(citation.quote, args.quote);
  assert.equal(citation.author, '甲');
  assert.equal(citation.status, 'confirmed');
  assert.equal((await call(writer, 'remember', args)).id, saved.id);
  const proposal = await call(writer, 'remember', {
    title: '备选样品', content: '考虑再做一张。', quote: '要不要再加一张样图？', status: 'pending'
  });
  assert.equal((await call(reader, 'read_memory', { id: proposal.id })).status, 'pending');
  assert.deepEqual((await call(reader, 'recall', { query: 'FEN751' })).map(row => row.id), [saved.id]);
  const repeated = await call(writer, 'remember', { ...args, eventId: 'test-chat-9/turn-1/decision-1' });
  assert.notEqual(repeated.id, saved.id);
  await assert.rejects(connect(accounts[2]), { code: 404 });
  await assert.rejects(connect(accounts[3]), { code: 404 });
});
