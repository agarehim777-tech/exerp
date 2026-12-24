import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const archive = 'backup.tgz.cms';
const manifest = 'SHA256SUMS';

export function destination(env) {
  const keys = ['BACKUP_S3_URI', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_DEFAULT_REGION'];
  if (!keys.some(k => env[k]) && !env.REQUIRE_OFFSITE) return null;
  if (!keys.every(k => env[k]) || !/^s3:\/\/[a-z0-9][a-z0-9.-]{1,61}[a-z0-9](?:\/[\w.-]+)*\/?$/.test(env.BACKUP_S3_URI)
      || !/^\d+$/.test(env.GITHUB_RUN_ID) || !/^\d+$/.test(env.GITHUB_RUN_ATTEMPT)) throw new Error('OFFSITE_CONFIG');
  return env.BACKUP_S3_URI.replace(/\/$/, '') + '/' + env.GITHUB_RUN_ID + '/' + env.GITHUB_RUN_ATTEMPT;
}

async function checksum(file) {
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(file)) hash.update(bytes);
  return hash.digest('hex');
}

function aws(from, to, upload) {
  execFileSync('aws', ['s3', 'cp', from, to, '--only-show-errors', ...(upload ? ['--sse', 'AES256'] : [])],
    { stdio: 'ignore', timeout: 300000 });
}

export async function verifyCopy(source, target, copy = aws) {
  const expected = await readFile(join(source, manifest), 'utf8');
  if (expected !== (await checksum(join(source, archive))) + '  ' + archive + '\n') throw new Error('SOURCE_CHECKSUM');
  const temp = await mkdtemp(join(tmpdir(), 'exerp-readback-'));
  try {
    for (const file of [archive, manifest]) {
      await copy(join(source, file), target + '/' + file, true);
      await copy(target + '/' + file, join(temp, file), false);
    }
    if (await readFile(join(temp, manifest), 'utf8') !== expected ||
        await checksum(join(temp, archive)) !== expected.slice(0, 64)) throw new Error('READBACK_CHECKSUM');
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const target = destination(process.env);
    if (!target) console.warn('::warning::OFFSITE_NOT_CONFIGURED: only the GitHub backup exists.');
    else {
      await verifyCopy('encrypted', target);
      console.log('OFFSITE_VERIFIED');
    }
  } catch {
    console.error('::error::OFFSITE_FAILED: check configuration, S3 access and archive integrity.');
    process.exitCode = 1;
  }
}
