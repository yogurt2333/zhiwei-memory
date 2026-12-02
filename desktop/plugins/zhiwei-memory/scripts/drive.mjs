import { randomUUID } from 'node:crypto';
import { openAsBlob } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';

async function memberToken() {
  if (process.env.ZHIWEI_DRIVE_ACCESS_TOKEN) return process.env.ZHIWEI_DRIVE_ACCESS_TOKEN;
  const path = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!path) throw Error('需要 Google Drive 用户授权。');
  const account = JSON.parse(await readFile(path, 'utf8'));
  if (account.type !== 'authorized_user' || !account.refresh_token || !account.client_id || !account.client_secret) {
    throw Error('需要已授权访问目标文件夹的 Google OAuth 用户凭证。');
  }
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: account.refresh_token,
      client_id: account.client_id, client_secret: account.client_secret })
  });
  if (!response.ok) throw Error('Google 授权刷新失败：HTTP ' + response.status);
  const data = await response.json();
  if (!data.access_token) throw Error('Google 未返回访问令牌。');
  return data.access_token;
}

export function googleDrive(token = memberToken, request = fetch) {
  async function api(path, options = {}) {
    return request('https://www.googleapis.com/' + path, {
      ...options, redirect: 'error', signal: AbortSignal.timeout(120000),
      headers: { ...options.headers, Authorization: 'Bearer ' + await token() }
    });
  }
  async function json(response) {
    if (!response.ok) throw Error('Drive HTTP ' + response.status);
    return response.json();
  }
  return {
    async allocate() {
      const { ids } = await json(await api('drive/v3/files/generateIds?count=1&space=drive'));
      if (!ids?.[0]) throw Error('Drive 未返回文件 ID。');
      return ids[0];
    },
    async upload(id, folder, name, path, md5) {
      const type = ({ '.md': 'text/markdown', '.txt': 'text/plain', '.pdf': 'application/pdf',
        '.csv': 'text/csv', '.json': 'application/json' })[extname(name).toLowerCase()] ?? 'application/octet-stream';
      const metadata = { id, name, parents: [folder], mimeType: type };
      const boundary = 'zhiwei-' + randomUUID();
      const body = new Blob([`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
        JSON.stringify(metadata), `\r\n--${boundary}\r\nContent-Type: ${type}\r\n\r\n`,
        await openAsBlob(path), `\r\n--${boundary}--\r\n`]);
      const fields = 'supportsAllDrives=true&fields=id,name,parents,md5Checksum,trashed,webViewLink';
      let response = await api('upload/drive/v3/files?uploadType=multipart&' + fields, {
        method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body
      });
      if (response.status === 409) response = await api('drive/v3/files/' + encodeURIComponent(id) + '?' + fields);
      const file = await json(response);
      if (file.id !== id || !file.parents?.includes(folder) || file.md5Checksum !== md5 || file.trashed) {
        throw Error('Drive 文件内容或归属与本地快照不符。');
      }
      return { id, name, webViewLink: file.webViewLink ?? 'https://drive.google.com/open?id=' + encodeURIComponent(id) };
    }
  };
}
