import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, link, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { googleDrive } from './drive.mjs';

async function readJson(path) {
  try { return JSON.parse(await readFile(path, 'utf8')); }
  catch (err) { if (err.code !== 'ENOENT') throw err; }
}

// Publish complete metadata once, including when two retry workers run together.
async function publishJson(path, data) {
  const temp = path + '.' + randomUUID();
  await writeFile(temp, JSON.stringify(data), { mode: 0o600 });
  try {
    await link(temp, path);
    return data;
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    return await readJson(path);
  } finally { await rm(temp, { force: true }); }
}

export async function enqueue(box, source, folder) {
  if (!(await stat(source)).isFile()) throw Error('Select a completed result file.');
  await mkdir(box, { recursive: true, mode: 0o700 });
  const temp = await mkdtemp(join(box, '.stage-'));
  const name = basename(source);
  try {
    const snapshot = join(temp, 'content');
    await copyFile(source, snapshot);
    const key = createHash('sha256').update(name).update('\0');
    const checksum = createHash('md5');
    for await (const chunk of createReadStream(snapshot)) { key.update(chunk); checksum.update(chunk); }
    const entry = { id: key.digest('hex'), name, md5: checksum.digest('hex'), folder };
    await writeFile(join(temp, 'entry.json'), JSON.stringify(entry));
    try { await rename(temp, join(box, entry.id)); }
    catch (err) {
      if (!['ENOTEMPTY', 'EEXIST', 'EPERM'].includes(err.code) ||
          (await readJson(join(box, entry.id, 'entry.json')))?.id !== entry.id) throw err;
    }
    const stored = await readJson(join(box, entry.id, 'entry.json'));
    if (stored.folder && folder && stored.folder !== folder) throw Error('Result belongs to a different Drive folder.');
    return stored;
  } finally { await rm(temp, { recursive: true, force: true }); }
}

export async function syncResult(box, id, folder, drive) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw Error('Invalid result ID.');
  const dir = join(box, id);
  const entry = await readJson(join(dir, 'entry.json'));
  if (!entry) throw Error('Missing local result.');
  if (entry.folder && entry.folder !== folder) throw Error('Result belongs to a different Drive folder.');
  const path = join(dir, 'destination.json');
  const target = await readJson(path) ?? await publishJson(path, { folder, id: await drive.allocate() });
  if (target.folder !== folder) throw Error('Result already assigned to a different Drive folder.');
  const receipt = join(dir, 'receipt.json');
  if (target.connector) {
    const uploaded = await readJson(receipt);
    if (uploaded) return uploaded;
    throw Error('请通过 Google Drive 连接核对该成果的上传回执。');
  }
  return await readJson(receipt) ?? await publishJson(receipt,
    await drive.upload(target.id, folder, entry.name, join(dir, 'content'), entry.md5));
}

export async function connectorResult(box, id, folder, metadata) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw Error('Invalid result ID.');
  const dir = join(box, id);
  const entry = await readJson(join(dir, 'entry.json'));
  if (!entry) throw Error('Missing local result.');
  if (entry.folder && entry.folder !== folder) throw Error('Result belongs to a different Drive folder.');
  const nonce = randomUUID();
  const target = await publishJson(join(dir, 'destination.json'), { folder, nonce, connector: true });
  if (!target.connector || target.folder !== folder) throw Error('Result already assigned to another destination.');
  const receiptPath = join(dir, 'receipt.json');
  const receipt = await readJson(receiptPath);
  if (receipt) return receipt;
  const suffix = extname(entry.name);
  const name = basename(entry.name, suffix) + ' [' + id.slice(0, 16) + ']' + suffix;
  if (!metadata) {
    let attempt = target;
    while (await readJson(join(dir, 'released-' + attempt.nonce))) {
      attempt = await publishJson(join(dir, 'retry-' + attempt.nonce), { nonce });
    }
    return {
      action: attempt.nonce === nonce ? 'upload' : 'find-existing', lease: attempt.nonce, name,
      file: join(dir, 'content'), folder, md5Checksum: entry.md5
    };
  }
  if (!metadata.id || metadata.trashed || metadata.name !== name ||
      !metadata.parents?.includes(folder) || metadata.md5Checksum !== entry.md5) {
    throw Error('Drive 回执与快照不符。');
  }
  return publishJson(receiptPath, {
    id: metadata.id, name, webViewLink: 'https://drive.google.com/open?id=' + encodeURIComponent(metadata.id)
  });
}

export async function releaseClaim(box, id, lease) {
  if (!/^[a-f0-9]{64}$/.test(id) || !/^[a-f0-9-]{36}$/.test(lease)) throw Error('Invalid upload lease.');
  const dir = join(box, id);
  let attempt = await readJson(join(dir, 'destination.json'));
  if (!attempt?.connector) throw Error('Missing connector claim.');
  while (attempt && attempt.nonce !== lease) attempt = await readJson(join(dir, 'retry-' + attempt.nonce));
  if (!attempt) throw Error('Unknown upload attempt.');
  await publishJson(join(dir, 'released-' + lease), { state: 'definitely-not-created' });
}

async function run([command, file, extra]) {
  const box = process.env.ZHIWEI_OUTBOX ?? join(process.env.LOCALAPPDATA ?? homedir(), 'ZhiweiMemory', 'outbox');
  await mkdir(box, { recursive: true, mode: 0o700 });
  const config = join(box, 'drive-folder.json');
  if (command === 'configure') {
    if (!/^[\w-]+$/.test(file ?? '')) throw Error('需要指定 Drive 文件夹 ID。');
    const current = await publishJson(config, { folder: file });
    if (current.folder !== file) throw Error('此待传目录已绑定其他文件夹。');
    console.log(JSON.stringify(current));
    return;
  }
  const configured = (await readJson(config))?.folder;
  const environment = process.env.ZHIWEI_DRIVE_FOLDER_ID;
  if (configured && environment && configured !== environment) throw Error('Conflicting Drive folder settings.');
  const folder = configured ?? environment;
  if (command === 'release-unsent') {
    await releaseClaim(box, file, extra);
    return;
  }
  if (['claim', 'ack'].includes(command)) {
    if (!folder) throw Error('需先配置内部 Drive 文件夹。');
    const meta = command === 'ack' ? JSON.parse(await readFile(extra, 'utf8')) : undefined;
    console.log(JSON.stringify(await connectorResult(box, file, folder, meta)));
    return;
  }
  let savedId;
  if (command === 'save' && file) {
    const entry = await enqueue(box, resolve(file), folder);
    savedId = entry.id;
    console.log(JSON.stringify({ file: resolve(file), resultId: entry.id }));
  } else if (command !== 'sync') {
    throw Error('Use: node results.mjs save <finished-file> | sync');
  }
  if (!folder) { console.log('待同步：尚未配置内部 Drive 文件夹。'); return; }
  await mkdir(box, { recursive: true });
  const drive = googleDrive();
  for (const id of await readdir(box)) {
    if (!/^[a-f0-9]{64}$/.test(id)) continue;
    // A completed entry belongs to its original folder even if the user's default changes.
    const receipt = await readJson(join(box, id, 'receipt.json'));
    if (receipt) {
      if (id === savedId) console.log(JSON.stringify(receipt));
      continue;
    }
    if (!process.env.ZHIWEI_DRIVE_ACCESS_TOKEN && !process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      console.log(JSON.stringify({ state: 'pending-connector', id, folder }));
      continue;
    }
    try { console.log(JSON.stringify(await syncResult(box, id, folder, drive))); }
    catch (err) { console.error('待补传', id, err.message); process.exitCode = 1; }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  run(process.argv.slice(2)).catch(err => { console.error(err.message); process.exitCode = 1; });
}
