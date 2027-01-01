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
db.exec(readFileSync(join(here, '../schema.sql'), 'utf8'))

// columns added after the first deploy; CREATE TABLE IF NOT EXISTS leaves older databases alone
const seriesColumns = db.prepare('PRAGMA table_info(series)').all() as { name: string }[]
if (!seriesColumns.some((c) => c.name === 'status')) {
  db.exec("ALTER TABLE series ADD COLUMN status TEXT NOT NULL DEFAULT 'planned'")
}

const env: Env = {
  DB: d1FromSqlite(db),
  JWT_SECRET: process.env.JWT_SECRET || 'dev-secret-change-me',
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || '',
  ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://localhost:4173',
  ALLOWED_EMAILS: process.env.ALLOWED_EMAILS || 'owner@example.com',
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
