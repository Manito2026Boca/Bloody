// Real SQL/roles in disposable PGlite. No provider, remote URL or real accounts.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
assert(process.env.MANITO_PGLITE_MODULE, 'Set MANITO_PGLITE_MODULE to external PGlite entrypoint');
const { PGlite } = await import(pathToFileURL(resolve(process.env.MANITO_PGLITE_MODULE)).href);
const migrations = readdirSync(resolve(root, 'supabase/migrations')).filter(name => name.endsWith('_support_ai_001.sql'));
assert.equal(migrations.length, 1, 'One scoped migration required');
const fixture = readFileSync(resolve(root, 'supabase/tests/support_ai_001_fixture.sql'), 'utf8');
const migration = readFileSync(resolve(root, 'supabase/migrations', migrations[0]), 'utf8');
let stage = 'fixture';
const db = new PGlite();
try {
  await db.exec(fixture);
  await db.exec('create publication supabase_realtime');
  stage = 'migration'; await db.exec(migration);
  stage = 'assertions'; await db.exec(readFileSync(resolve(root, 'supabase/tests/support_ai_001.sql'), 'utf8'));
  const checks = await db.query('select count(*)::int as count from support_test_checks');
  console.log(`SUPPORT-AI local SQL: PASS ${checks.rows[0].count} assertions; anon/authenticated/service_role, RLS, replay, quota, late finish, privacy/redaction.`);
} catch (error) {
  console.error(`SUPPORT-AI local SQL: FAIL stage=${stage} code=${error.code || 'ERROR'}`);
  // Only synthetic assertion labels or the SQL parser's bounded diagnostic.
  console.error(String(error.message).slice(0, 400));
  process.exitCode = 1;
} finally { await db.close(); }
if (!process.exitCode) {
  const withoutPublication = new PGlite();
  try {
    await withoutPublication.exec(fixture); await withoutPublication.exec(migration);
    const tables = await withoutPublication.query("select count(*)::int as count from pg_tables where schemaname='public' and tablename like 'support_%'");
    assert.equal(tables.rows[0].count, 4);
    console.log('SUPPORT-AI migration without Realtime publication: PASS (four tables).');
  } catch (error) { console.error('SUPPORT-AI no-publication branch: FAIL', error.code || 'ERROR'); process.exitCode = 1; }
  finally { await withoutPublication.close(); }
}
console.log('Limits: PGlite is not multi-session concurrency, deployed Supabase, Realtime delivery, provider or Human Test evidence.');
