// Runs once before the server tests: creates the _test database if it's missing and
// applies every migration in server/db/migrations to it. The dev database is never touched.
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { Client, Pool } from 'pg'
import { assertTestDatabaseName, databaseName, resolveTestEnv } from './test-database.ts'

function explain(err: unknown): string {
  const code = (err as { code?: string }).code
  if (code === 'ECONNREFUSED') return 'Postgres is not running. Start it with `npm run db:up` (Docker Desktop must be running).'
  if (code === '28P01') return 'Postgres rejected the DATABASE_URL credentials from .env.local.'
  return err instanceof Error ? err.message : String(err)
}

export default async function setup(): Promise<void> {
  const { env, problem } = resolveTestEnv()
  if (problem) throw new Error(`Server tests can't run: ${problem}`)

  const url = env.DATABASE_URL
  const name = databaseName(url)
  assertTestDatabaseName(name)

  const adminUrl = new URL(url)
  adminUrl.pathname = '/postgres'
  const admin = new Client({ connectionString: adminUrl.toString() })
  try {
    await admin.connect()
    const existing = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name])
    // Safe to interpolate: assertTestDatabaseName allows only [a-z0-9_].
    if (existing.rowCount === 0) await admin.query(`CREATE DATABASE "${name}"`)
  } catch (err) {
    throw new Error(`Server tests can't run: ${explain(err)}`, { cause: err })
  } finally {
    await admin.end().catch(() => {})
  }

  const pool = new Pool({ connectionString: url })
  try {
    await migrate(drizzle(pool), { migrationsFolder: 'server/db/migrations' })
  } catch (err) {
    throw new Error(`Couldn't migrate the test database: ${explain(err)}`, { cause: err })
  } finally {
    await pool.end()
  }
}
