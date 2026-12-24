import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'

const local = createRequire(new URL('../../outputs/qa-isolation/local.cjs', import.meta.url))
const { PGlite } = local('@electric-sql/pglite')
const { pgcrypto } = local('@electric-sql/pglite/contrib/pgcrypto')
const db = new PGlite({ extensions: { pgcrypto } })
const read = name => readFileSync(new URL(name, import.meta.url), 'utf8')
const dir = '../../supabase/migrations/'
const base = '20261027100000'
const files = readdirSync(new URL(dir, import.meta.url)).filter(f => f.endsWith('.sql')).sort()
// Snapshot local SQL together so concurrent edits cannot mix migration revisions.
const tests = '../../supabase/tests/'
const suites = readdirSync(new URL(tests, import.meta.url))
  .filter(name => /^qa_(isolation|matching|metrics|visibility).*\.sql$/.test(name)).sort()
const sources = new Map([
  'bootstrap.sql', 'legacy.sql', ...files.map(f => dir + f), ...suites.map(f => tests + f)
].map(path => [path, read(path)]))
let step = 'bootstrap.sql'
try {
  await db.exec(sources.get(step))
  for (const file of files) {
    if (file.startsWith(base)) {
      step = 'legacy.sql'
      await db.exec(sources.get(step))
    }
    step = file
    let sql = sources.get(dir + file).replace(/^create extension if not exists pg_(cron|net)( with schema extensions)?;/gmi, '')
    if (file.startsWith('20260914150000_')) {
      // Run ADMIN-001 against a synthetic owner only.
      await db.exec("insert into auth.users(id,email) values ('10000000-0000-4000-8000-000000000099','admin@example.invalid')")
      sql = sql.replace(/lower\('[^']+@[^']+'\)/gi, "lower('admin@example.invalid')")
    }
    await db.exec(sql)
  }
  const batch = files.filter(f => f >= base)
  console.log(files.length, 'migrations applied', batch)

  for (const [path, sql] of sources) {
    if (read(path) !== sql) report(Error("SQL changed during run, repeat: " + path))
  }
  for (step of suites) {
    try {
      await db.exec(sources.get(tests + step))
      console.log('PASS', step)
    } catch (error) {
      report(error)
      await db.exec('rollback')
    }
  }
  for (const version of ['20261027100000','20261027101000','20261027102000','20261027103000']) {
    if (!batch.some(file => file.startsWith(version + '_'))) report(Error('Missing migration ' + version))
  }
  for (const suite of ['isolation','matching','metrics','visibility']) {
    if (!suites.includes('qa_' + suite + '.sql')) report(Error('Missing suite ' + suite))
  }
} catch (error) {
  report(error)
} finally {
  await db.close()
}

function report(error) {
  console.error(step, error.code, error.message, error.where ?? '', error.position ?? '')
  process.exitCode = 1
}
