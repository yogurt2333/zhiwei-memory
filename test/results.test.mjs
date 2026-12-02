import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connectorResult, enqueue, releaseClaim, syncResult } from '../desktop/plugins/zhiwei-memory/scripts/results.mjs';
import { googleDrive } from '../desktop/plugins/zhiwei-memory/scripts/drive.mjs';

test('an offline result survives edits to the original and a lost Drive acknowledgement', async t => {
  const root = await mkdtemp(join(tmpdir(), 'zhiwei-result-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, '交付说明.md');
  await writeFile(source, '已确认先做三张样图。');
  const box = join(root, 'outbox');
  const entry = await enqueue(box, source);
  assert.equal((await enqueue(box, source)).id, entry.id);
  await writeFile(source, '第二版');
  let attempts = 0;
  const stored = new Map();
  const drive = {
    async allocate() { return 'drive-123'; },
    async upload(id, folder, name, file) {
      attempts++;
      if (!stored.has(id)) {
        stored.set(id, { folder, name, content: await readFile(file, 'utf8') });
        throw Error('Disconnected after upload');
      }
      return { id, webViewLink: 'https://drive.google.com/open?id=' + id };
    }
  };
  await assert.rejects(syncResult(box, entry.id, 'team-folder', drive), /Disconnected/);
  await assert.rejects(syncResult(box, entry.id, 'another-folder', drive), /folder/i);
  const receipt = await syncResult(box, entry.id, 'team-folder', drive);
  assert.equal(receipt.id, 'drive-123');
  assert.equal((await syncResult(box, entry.id, 'team-folder', drive)).id, receipt.id);
  assert.deepEqual([...stored.values()], [{ folder: 'team-folder', name: '交付说明.md', content: '已确认先做三张样图。' }]);
  assert.equal(attempts, 2);
});

test('only one connector client can create a given result and the receipt checks the bytes', async t => {
  const root = await mkdtemp(join(tmpdir(), 'zhiwei-connector-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = join(root, 'notes.md');
  await writeFile(file, 'done');
  const box = join(root, 'queue');
  const entry = await enqueue(box, file);
  const claim = () => connectorResult(box, entry.id, 'team');
  const attempts = await Promise.all([claim(), claim()]);
  assert.deepEqual(attempts.map(x => x.action).sort(), ['find-existing', 'upload']);
  await releaseClaim(box, entry.id, attempts.find(x => x.action === 'upload').lease);
  assert.equal((await claim()).action, 'upload');
  const data = { id: 'drive-id', name: attempts[0].name, parents: ['team'], md5Checksum: entry.md5 };
  await assert.rejects(connectorResult(box, entry.id, 'team', { ...data, parents: ['outside'] }), /不符/);
  await connectorResult(box, entry.id, 'team', data);
  assert.equal((await claim()).id, 'drive-id');
});

test('a snapshot queued offline stays bound to its original internal folder', async t => {
  const root = await mkdtemp(join(tmpdir(), 'zhiwei-bound-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'plan.txt');
  await writeFile(source, 'internal');
  const box = join(root, 'queue');
  const entry = await enqueue(box, source, 'internal-folder');
  await assert.rejects(connectorResult(box, entry.id, 'unrelated-folder'), /folder/i);
  await assert.rejects(syncResult(box, entry.id, 'unrelated-folder', {}), /folder/i);
});

test('Drive retry checks the existing file in the requested folder before acknowledging', async t => {
  const root = await mkdtemp(join(tmpdir(), 'zhiwei-drive-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'notes.txt');
  await writeFile(source, 'meeting');
  const requests = [];
  const drive = googleDrive(async () => 'fixture', async (url, options) => {
    requests.push(url);
    if (options.method === 'POST') {
      assert.match(await options.body.text(), /"parents":\["team"\]/);
      return new Response('{}', { status: 409 });
    }
    return Response.json({ id: 'unique', parents: ['team'], md5Checksum: 'checksum', trashed: false });
  });
  assert.equal((await drive.upload('unique', 'team', 'notes.txt', source, 'checksum')).id, 'unique');
  assert.match(requests[1], /files\/unique\?/);
  await assert.rejects(drive.upload('unique', 'team', 'notes.txt', source, 'mismatch'), /不符/);
});
