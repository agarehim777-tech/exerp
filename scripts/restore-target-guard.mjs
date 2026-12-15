// Production is never a restore target. The backup project (cvjctwgdyzhijhzhhjqd) is the planned
// restore target: it holds a copy of production restored from the nightly backup, and CI no
// longer writes to it.
export const PRODUCTION_PROJECT_REF = 'tcqdhwtnjrwpfdxoijmv';
export const BACKUP_PROJECT_REF = 'cvjctwgdyzhijhzhhjqd';
export const protectedProjects = [PRODUCTION_PROJECT_REF];

export function validateRestoreTarget(env) {
  if (env.RESTORE_CONFIRMATION !== 'RESTORE') throw new Error("confirmation == 'RESTORE' required");
  const ref = env.RESTORE_PROJECT_REF;
  if (!/^[a-z]{20}$/.test(ref ?? '') || protectedProjects.includes(ref)) {
    throw new Error('Restore target must be a separate project (the backup project), never production');
  }
  const url = new URL(env.RESTORE_DATABASE_URL);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.password
    || !['', '/', '/postgres'].includes(url.pathname) || url.search || url.hash
    || (url.port && url.port !== '5432')) {
    throw new Error('Restore requires the postgres database and a direct or session connection on port 5432');
  }
  const username = decodeURIComponent(url.username);
  if (protectedProjects.some((id) => url.hostname.includes(id) || username.includes(id))) {
    throw new Error('Protected database cannot be a restore target');
  }
  const direct = url.hostname === `db.${ref}.supabase.co` && username === 'postgres';
  const pooled = /^(?:[a-z0-9-]+\.)?pooler\.supabase\.com$/.test(url.hostname) && username === `postgres.${ref}`;
  if (!direct && !pooled) {
    throw new Error('Unexpected restore target');
  }
  if (env.RESTORE_DATABASE_URL === env.SUPABASE_DB_URL) throw new Error('Refuse production as restore target');
  return ref;
}

if (process.argv[1]?.endsWith('restore-target-guard.mjs')) {
  validateRestoreTarget(process.env);
  console.log('Restore target verified');
}
