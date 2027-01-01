import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'
import { Hono } from 'hono'
import { serve } from '@hono/node-server'
import { corsHeaders, handle, materialiseAll, recomputeAllTotals, type Env } from './index'
import { d1FromSqlite } from './d1'

const here = dirname(fileURLToPath(import.meta.url))
const dbPath = process.env.DB_PATH || join(here, '../../data/maasrot.db')
mkdirSync(dirname(dbPath), { recursive: true })

const db = new Database(dbPath)
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')
// columns added after a deploy; CREATE TABLE IF NOT EXISTS leaves older databases alone,
// so they have to exist before the schema's triggers are created
const hasTable = (name: string) =>
  Boolean(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name))
const columnsOf = (name: string) => (db.prepare(`PRAGMA table_info(${name})`).all() as { name: string }[]).map((c) => c.name)

if (hasTable('entries')) {
  const entryColumns = columnsOf('entries')
  if (!entryColumns.includes('currency')) db.exec("ALTER TABLE entries ADD COLUMN currency TEXT NOT NULL DEFAULT ''")
  if (!entryColumns.includes('rate')) db.exec('ALTER TABLE entries ADD COLUMN rate REAL NOT NULL DEFAULT 1')
  if (!entryColumns.includes('amount_primary')) db.exec('ALTER TABLE entries ADD COLUMN amount_primary INTEGER NOT NULL DEFAULT 0')
}

// the totals table gained a running income total; older databases need the column,
// and their triggers have to be rebuilt because CREATE TRIGGER IF NOT EXISTS keeps the old ones
if (hasTable('totals') && !columnsOf('totals').includes('income')) {
  db.exec('ALTER TABLE totals ADD COLUMN income INTEGER NOT NULL DEFAULT 0')
}
// the totals triggers are always rebuilt from the schema, because CREATE TRIGGER IF NOT EXISTS
// would otherwise keep an older trigger body after the definition changes
if (hasTable('entries')) {
  db.exec(
    'DROP TRIGGER IF EXISTS entries_totals_ins; DROP TRIGGER IF EXISTS entries_totals_upd; DROP TRIGGER IF EXISTS entries_totals_del;',
  )
}

db.exec(readFileSync(join(here, '../schema.sql'), 'utf8'))

// rebuild the per-month subtotals from the records, so a change in what a month counts
// reaches databases that already have stored months
if (hasTable('month_totals') && hasTable('entries')) {
  db.exec(`
    DELETE FROM month_totals;
    INSERT INTO month_totals (user_id, month, income, donation, entry_count)
    SELECT user_id, substr(date, 1, 7),
           IFNULL(SUM(CASE WHEN kind = 'income' THEN amount_primary ELSE 0 END), 0),
           IFNULL(SUM(CASE WHEN kind = 'donation' THEN amount_primary ELSE 0 END), 0),
           count(*)
      FROM entries WHERE deleted_at IS NULL GROUP BY user_id, substr(date, 1, 7)
  `)
}

// repair the running income total against the records themselves
if (hasTable('totals')) {
  db.exec(`UPDATE totals SET income = (
    SELECT IFNULL(SUM(e.amount_primary), 0) FROM entries e
     WHERE e.user_id = totals.user_id AND e.deleted_at IS NULL
       AND e.kind = 'income' AND e.status = 'confirmed')`)
}

if (hasTable('settings')) {
  const settingsColumns = columnsOf('settings')
  if (!settingsColumns.includes('currency_chosen')) {
    db.exec('ALTER TABLE settings ADD COLUMN currency_chosen INTEGER NOT NULL DEFAULT 0')
  }
  // an account that already has records has plainly chosen: lock it
  db.exec(`UPDATE settings SET currency_chosen = 1
            WHERE currency_chosen = 0
              AND EXISTS (SELECT 1 FROM entries e WHERE e.user_id = settings.user_id AND e.deleted_at IS NULL)`)
}

if (hasTable('series')) {
  const seriesColumns = columnsOf('series')
  if (!seriesColumns.includes('status')) {
    db.exec("ALTER TABLE series ADD COLUMN status TEXT NOT NULL DEFAULT 'planned'")
  }
  if (!seriesColumns.includes('currency')) {
    db.exec("ALTER TABLE series ADD COLUMN currency TEXT NOT NULL DEFAULT ''")
  }
  db.exec("UPDATE series SET currency = IFNULL((SELECT s.currency FROM settings s WHERE s.user_id = series.user_id), 'ILS') WHERE currency = ''")
}

// older records were all in the account's primary currency at a rate of one
db.exec(`
  UPDATE entries
     SET currency = IFNULL((SELECT s.currency FROM settings s WHERE s.user_id = entries.user_id), 'ILS')
   WHERE currency = '';
  UPDATE entries SET amount_primary = amount WHERE amount_primary = 0;
  INSERT OR IGNORE INTO currencies (user_id, code, created_at)
    SELECT user_id, currency, datetime('now') FROM settings;
`)

const env: Env = {
  DB: d1FromSqlite(db),
  JWT_SECRET: process.env.JWT_SECRET || 'dev-secret-change-me',
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || '',
  ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://localhost:4173',
  // no allow-list unless one is set: an unset variable must not lock the app to a placeholder address
  ALLOWED_EMAILS: process.env.ALLOWED_EMAILS || '',
  DEV_AUTH: process.env.DEV_AUTH,
}

if (!process.env.JWT_SECRET) console.warn('JWT_SECRET is not set; using a development secret.')

// the stored totals are kept current by triggers; a start-up recount repairs anything from an older build
try {
  await recomputeAllTotals(env)
} catch (error) {
  console.error('totals recount failed', error)
}

const app = new Hono()
app.all('*', async (c) => {
  const request = c.req.raw
  const cors = corsHeaders(env, request.headers.get('origin'))
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  try {
    const response = await handle(request, env, new URL(request.url))
    for (const [key, value] of Object.entries(cors)) response.headers.set(key, value)
    return response
  } catch (error) {
    console.error('unhandled', error)
    const response = Response.json({ error: 'Something went wrong.' }, { status: 500 })
    for (const [key, value] of Object.entries(cors)) response.headers.set(key, value)
    return response
  }
})

const port = Number(process.env.PORT || 8787)
serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, (info) => {
  console.log(`maasrot api listening on :${info.port}`)
})

// recurring records are created on request too; this keeps a quiet day correct
const runDaily = async () => {
  try {
    await materialiseAll(env)
  } catch (error) {
    console.error('daily materialise failed', error)
  }
}
setTimeout(runDaily, 5000)
setInterval(runDaily, 6 * 60 * 60 * 1000)
