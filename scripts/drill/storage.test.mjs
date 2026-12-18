import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { archiveStorage, verifyStorage } from '../storage-archive.mjs';

test('round trip, corruption, restricted objects and mid-export changes', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'erp-storage-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const object = { name: 'qa/report.pdf', bucket: 'test', size: 3, isPublic: true };
  const download = async () => new Response('ERP');
  await archiveStorage(dir, [object], download);
  assert.equal(await verifyStorage(dir), 1);
  const [key] = await readdir(join(dir, 'objects'));
  await writeFile(join(dir, 'objects', key), 'BAD');
  await assert.rejects(verifyStorage(dir), /checksum/);
  await assert.rejects(archiveStorage(dir, [{ ...object, isPublic: false }], download), /Private/);
  await assert.rejects(archiveStorage(dir, [{ ...object, etag: 'changed' }], download), /changed/);
});
