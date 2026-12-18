import { describe, expect, it } from 'vitest'
import { assertTestDatabaseName, testDatabaseUrl } from './test-database.ts'

describe('testDatabaseUrl', () => {
  it('adds _test to the dev database name and keeps everything else', () => {
    expect(testDatabaseUrl('postgres://pm:secret@localhost:5433/pm')).toBe('postgres://pm:secret@localhost:5433/pm_test')
  })

  it('refuses a database that is not on this machine', () => {
    expect(() => testDatabaseUrl('postgres://pm:secret@db.example.com:5432/pm')).toThrow(/local Postgres/)
  })

  it('refuses a dev database whose name already ends in _test', () => {
    expect(() => testDatabaseUrl('postgres://pm:secret@localhost:5433/pm_test')).toThrow(/already ends in _test/)
  })
})

describe('assertTestDatabaseName', () => {
  it('only accepts names ending in _test', () => {
    expect(() => assertTestDatabaseName('pm_test')).not.toThrow()
    expect(() => assertTestDatabaseName('pm')).toThrow()
    expect(() => assertTestDatabaseName('pm_test; drop table x')).toThrow()
  })
})
