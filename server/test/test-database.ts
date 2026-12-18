// Where the test suite's database lives. Tests never use the dev database: they use
// the same local Postgres and credentials as DATABASE_URL in .env.local, with "_test"
// added to the database name (pm -> pm_test). Used by vitest.config.ts and the
// server tests' global setup.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnv } from 'node:util'

/** Only for tests. Never used outside the test database. */
export const TEST_AUTH_SECRET = 'test-only-secret-not-used-outside-the-test-database'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/** Points at nothing, so a missing configuration can never fall back to the dev database. */
const UNCONFIGURED_URL = 'postgres://unconfigured.invalid:5432/unconfigured_test'

export function assertTestDatabaseName(name: string): void {
  if (!/^[a-z0-9_]+_test$/.test(name)) {
    throw new Error(`Refusing to use database "${name}" for tests: its name must end in _test.`)
  }
}

export function databaseName(url: string): string {
  return decodeURIComponent(new URL(url).pathname.replace(/^\//, ''))
}

/** The test database URL for a dev DATABASE_URL. Throws if that isn't a local Postgres URL. */
export function testDatabaseUrl(devUrl: string): string {
  let url: URL
  try {
    url = new URL(devUrl)
  } catch {
    throw new Error('DATABASE_URL is not a valid URL.')
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new Error('DATABASE_URL must be a postgres:// URL.')
  }
  if (!LOCAL_HOSTS.has(url.hostname)) {
    throw new Error(`Tests only run against a local Postgres, but DATABASE_URL points at "${url.hostname}".`)
  }
  const devName = databaseName(url.toString())
  if (!devName) throw new Error('DATABASE_URL has no database name.')
  if (devName.endsWith('_test')) {
    throw new Error(`The dev database "${devName}" already ends in _test. Give it another name so tests can't share it.`)
  }
  const testName = `${devName}_test`
  assertTestDatabaseName(testName)
  url.pathname = `/${testName}`
  return url.toString()
}

/** DATABASE_URL from .env.local (read without loading the rest into process.env), else the environment. */
function devDatabaseUrl(cwd: string): string | undefined {
  const file = join(cwd, '.env.local')
  if (existsSync(file)) {
    const fromFile = parseEnv(readFileSync(file, 'utf8')).DATABASE_URL
    if (fromFile) return fromFile
  }
  return process.env.DATABASE_URL
}

/**
 * Environment for every test worker. `problem` explains why the server tests can't run
 * (their global setup reports it); DATABASE_URL then points at nothing rather than at dev.
 */
export function resolveTestEnv(cwd = process.cwd()): { env: Record<string, string>; problem: string | null } {
  const env: Record<string, string> = {
    BETTER_AUTH_SECRET: TEST_AUTH_SECRET,
    CLIENT_ORIGIN: 'http://localhost:5173',
    DATABASE_URL: UNCONFIGURED_URL,
  }
  const devUrl = devDatabaseUrl(cwd)
  if (!devUrl) {
    return { env, problem: 'DATABASE_URL is not set. Copy .env.example to .env.local and fill it in.' }
  }
  try {
    env.DATABASE_URL = testDatabaseUrl(devUrl)
    return { env, problem: null }
  } catch (err) {
    return { env, problem: err instanceof Error ? err.message : String(err) }
  }
}
