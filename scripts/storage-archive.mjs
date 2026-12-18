import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { PRODUCTION_REF } from './production-db-url.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');

export async function archiveStorage(directory, objects, download = fetch) {
  await mkdir(join(directory, 'objects'), { recursive: true });
  const files = [];
  for (const { bucket, name, size, isPublic, etag } of objects) {
    if (!isPublic) throw new Error('Private storage requires a protected export. Backup incomplete.');
    const parts = [bucket, ...name.split('/')];
    if (parts.some(part => !part || part === '.' || part === '..')) throw new Error('Invalid storage path');
    const url = 'https://' + PRODUCTION_REF + '.supabase.co/storage/v1/object/public/' +
      parts.map(encodeURIComponent).join('/');
    const response = await download(url, { redirect: 'error', signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error('Storage export failed: HTTP ' + response.status);
    const bytes = Buffer.from(await response.arrayBuffer());
    const tag = response.headers.get('etag');
    if (size == null || bytes.length !== Number(size) || (etag && etag !== tag))
      throw new Error('Storage object changed during backup');
    const sha = digest(bytes);
    await writeFile(join(directory, 'objects', sha), bytes);
    files.push({ bucket, name, size, sha });
  }
  await writeFile(join(directory, 'storage.json'), JSON.stringify(files));
}

export async function verifyStorage(directory) {
  const files = JSON.parse(await readFile(join(directory, 'storage.json'), 'utf8'));
  for (const { sha, size } of files) {
    if (!/^[a-f0-9]{64}$/.test(sha)) throw new Error('Invalid storage digest');
    const bytes = await readFile(join(directory, 'objects', sha));
    if (digest(bytes) !== sha || bytes.length !== Number(size)) throw new Error('Storage checksum mismatch');
  }
  return files.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv[2] === 'export') {
      const objects = JSON.parse(await readFile('backup/storage-source.json', 'utf8'));
      await archiveStorage('backup', objects);
    }
    await verifyStorage('backup');
    console.log('Storage archive checks passed');
  } catch {
    console.error('Storage export or integrity check failed. Check permissions and source metadata.');
    process.exitCode = 1;
  }
}
