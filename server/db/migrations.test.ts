// E43 and E44: migrations 0002 to 0004 on a scratch database that already holds issues.
// The scratch database is named <test db name without _test>_migration_test and is dropped afterwards.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { isValidRank } from '../../shared/rank.ts'
import { DEFAULT_HIERARCHY, DEFAULT_SCHEME_NAME } from '../hierarchy/defaults.ts'
import { DEFAULT_PROJECT } from '../projects/defaults.ts'
import { DEFAULT_STATUSES, DEFAULT_WORKFLOW_NAME } from '../workflows/defaults.ts'
import { assertTestDatabaseName, databaseName, resolveTestEnv } from '../test/test-database.ts'

const folder = join(process.cwd(), 'server/db/migrations')
const journal = JSON.parse(readFileSync(join(folder, 'meta/_journal.json'), 'utf8')) as {
  entries: { tag: string }[]
}

const { env } = resolveTestEnv()
const testName = databaseName(env.DATABASE_URL)
const scratchName = `${testName.replace(/_test$/, '')}_migration_test`

function urlFor(name: string): string {
  const url = new URL(env.DATABASE_URL)
  url.pathname = `/${name}`
  return url.toString()
}

function statements(tag: string): string[] {
  return readFileSync(join(folder, `${tag}.sql`), 'utf8')
    .split('--> statement-breakpoint')
    .map((s) => s.trim())
    .filter(Boolean)
}

async function applyRange(client: Client, from: number, to: number): Promise<void> {
  // Like drizzle's migrator, apply the whole range in one transaction.
  await client.query('BEGIN')
  try {
    for (const entry of journal.entries.slice(from, to)) {
      for (const statement of statements(entry.tag)) await client.query(statement)
    }
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  }
}

async function freshScratch(): Promise<Client> {
  assertTestDatabaseName(scratchName)
  const admin = new Client({ connectionString: urlFor('postgres') })
  await admin.connect()
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${scratchName}" WITH (FORCE)`)
    await admin.query(`CREATE DATABASE "${scratchName}"`)
  } finally {
    await admin.end()
  }
  const client = new Client({ connectionString: urlFor(scratchName) })
  await client.connect()
  return client
}

let client: Client | null = null

async function reset(): Promise<Client> {
  if (client) await client.end().catch(() => {})
  client = await freshScratch()
  return client
}

afterAll(async () => {
  if (client) await client.end().catch(() => {})
  assertTestDatabaseName(scratchName)
  const admin = new Client({ connectionString: urlFor('postgres') })
  await admin.connect()
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${scratchName}" WITH (FORCE)`)
  } finally {
    await admin.end()
  }
})

beforeAll(() => {
  expect(journal.entries.map((e) => e.tag).slice(0, 2)).toEqual([
    '0000_motionless_the_renegades',
    '0001_overjoyed_the_renegades',
  ])
})

describe('migrations 0002 to 0004', () => {
  it('E43: existing issues survive unchanged and become parentless Tasks with ordered ranks', async () => {
    const c = await reset()
    await applyRange(c, 0, 2)

    await c.query(
      `INSERT INTO "user" ("id","name","email","email_verified","created_at","updated_at") VALUES ('u1','Real User','real@example.com',true,now(),now())`,
    )
    await c.query(`
      INSERT INTO "issue" ("title","description","status","created_by","created_at","updated_at") VALUES
        ('First', null, 'todo', null, '2025-01-01T10:00:00Z', '2025-01-02T10:00:00Z'),
        ('Second', 'Has a description', 'in_progress', 'u1', '2025-02-01T10:00:00Z', '2025-02-03T10:00:00Z'),
        ('Third', null, 'done', 'u1', '2025-03-01T10:00:00Z', '2025-03-01T10:00:00Z'),
        ('Fourth', 'x', 'todo', null, '2025-04-01T10:00:00Z', '2025-04-05T10:00:00Z')
    `)
    const before = (
      await c.query(
        `SELECT id, number, title, description, status, created_by, created_at, updated_at FROM issue ORDER BY number`,
      )
    ).rows

    await applyRange(c, 2, journal.entries.length)

    const after = (
      await c.query(
        `SELECT id, number, title, description, status, created_by, created_at, updated_at FROM issue ORDER BY number`,
      )
    ).rows
    expect(after).toEqual(before)

    const rows = (await c.query(`SELECT i.number, i.type_id, i.parent_id, i.rank, t.name AS type FROM issue i JOIN issue_type t ON t.id = i.type_id ORDER BY i.number`)).rows
    expect(rows).toHaveLength(4)
    for (const row of rows) {
      expect(row.type).toBe('Task')
      expect(row.parent_id).toBeNull()
      expect(isValidRank(row.rank)).toBe(true)
    }
    const ranks = rows.map((r) => r.rank as string)
    expect(ranks).toEqual([...ranks].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)))
    expect(new Set(ranks).size).toBe(4)

    const nullable = (
      await c.query(
        `SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name = 'issue' AND column_name IN ('type_id','rank','parent_id') ORDER BY column_name`,
      )
    ).rows
    expect(nullable).toEqual([
      { column_name: 'parent_id', is_nullable: 'YES' },
      { column_name: 'rank', is_nullable: 'NO' },
      { column_name: 'type_id', is_nullable: 'NO' },
    ])

    const seeded = (
      await c.query(
        `SELECT l.name AS level, l.position AS lp, t.name, t.icon, t.color, t.position, t.is_default FROM hierarchy_level l JOIN issue_type t ON t.level_id = l.id ORDER BY l.position, t.position`,
      )
    ).rows
    const expected = DEFAULT_HIERARCHY.flatMap((level, lp) =>
      level.types.map((t, position) => ({
        level: level.name,
        lp,
        name: t.name,
        icon: t.icon,
        color: t.color,
        position,
        is_default: t.isDefault,
      })),
    )
    expect(seeded).toEqual(expected)
  }, 60_000)

  it('E44: migrating a database with no issues succeeds', async () => {
    const c = await reset()
    await applyRange(c, 0, 2)
    await applyRange(c, 2, journal.entries.length)
    expect((await c.query(`SELECT count(*)::int AS n FROM hierarchy_level`)).rows[0].n).toBe(3)
    expect((await c.query(`SELECT count(*)::int AS n FROM issue_type`)).rows[0].n).toBe(5)
    expect((await c.query(`SELECT count(*)::int AS n FROM issue`)).rows[0].n).toBe(0)
  }, 60_000)
})

describe('migrations 0005 and 0006', () => {
  it('E31: existing issues keep their data and get the new defaults and reporter backfill', async () => {
    const c = await reset()
    const tags = journal.entries.map((e) => e.tag)
    const split = tags.indexOf('0005_premium_wild_pack')
    expect(split).toBe(5)
    await applyRange(c, 0, split)

    await c.query(
      `INSERT INTO "user" ("id","name","email","email_verified","created_at","updated_at") VALUES ('u1','Real User','real@example.com',true,now(),now())`,
    )
    const typeId = (await c.query(`SELECT id FROM issue_type WHERE name = 'Task'`)).rows[0].id as string
    await c.query(
      `INSERT INTO "issue" ("title","description","status","type_id","rank","created_by","created_at","updated_at") VALUES
        ('First', null, 'todo', $1, 'a0', null, '2025-01-01T10:00:00Z', '2025-01-02T10:00:00Z'),
        ('Second', '<b>text</b>', 'in_progress', $1, 'a1', 'u1', '2025-02-01T10:00:00Z', '2025-02-03T10:00:00Z')`,
      [typeId],
    )
    const cols = `id, number, title, description, status, type_id, parent_id, rank, created_by, created_at, updated_at`
    const before = (await c.query(`SELECT ${cols} FROM issue ORDER BY number`)).rows

    await applyRange(c, split, journal.entries.length)

    expect((await c.query(`SELECT ${cols} FROM issue ORDER BY number`)).rows).toEqual(before)
    const added = (
      await c.query(
        `SELECT number, priority, description_format, reporter_id, assignee_id, start_date, due_date, estimate FROM issue ORDER BY number`,
      )
    ).rows
    expect(added).toEqual([
      { number: 1, priority: 'medium', description_format: 'text', reporter_id: null, assignee_id: null, start_date: null, due_date: null, estimate: null },
      { number: 2, priority: 'medium', description_format: 'text', reporter_id: 'u1', assignee_id: null, start_date: null, due_date: null, estimate: null },
    ])
    expect((await c.query(`SELECT count(*)::int AS n FROM issue_label`)).rows[0].n).toBe(0)
  }, 60_000)
})

describe('migrations 0007 to 0009 (projects)', () => {
  const tags = journal.entries.map((e) => e.tag)

  it('the journal lists 0007 (generated), 0008_seed_default_project and 0009 in order', () => {
    expect(tags.length).toBeGreaterThanOrEqual(10)
    expect(tags[7]).toMatch(/^0007_/)
    expect(tags[8]).toBe('0008_seed_default_project')
    expect(tags[9]).toMatch(/^0009_/)
  })

  it('E1: issues numbered 1, 2 and 7 all land in BRK with the same numbers; nothing else changes; next_number is 8', async () => {
    const c = await reset()
    await applyRange(c, 0, 7)

    await c.query(
      `INSERT INTO "user" ("id","name","email","email_verified","created_at","updated_at") VALUES ('u1','Test User','test@example.com',true,now(),now())`,
    )
    const typeId = (await c.query(`SELECT id FROM issue_type WHERE name = 'Task'`)).rows[0].id as string
    await c.query(
      `INSERT INTO "issue" ("number","title","description","status","type_id","rank","created_by","created_at","updated_at") OVERRIDING SYSTEM VALUE VALUES
        (1, 'First', null, 'todo', $1, 'a0', null, '2025-01-01T10:00:00Z', '2025-01-02T10:00:00Z'),
        (2, 'Second', 'Has a description', 'in_progress', $1, 'a1', 'u1', '2025-02-01T10:00:00Z', '2025-02-03T10:00:00Z'),
        (7, 'Seventh', null, 'done', $1, 'a2', 'u1', '2025-03-01T10:00:00Z', '2025-03-05T10:00:00Z')`,
      [typeId],
    )
    const cols = `id, number, title, description, description_format, status, type_id, parent_id, rank, priority, reporter_id, assignee_id, start_date, due_date, estimate, created_by, created_at, updated_at`
    const before = (await c.query(`SELECT ${cols} FROM issue ORDER BY number`)).rows
    expect(before.map((r) => r.number)).toEqual([1, 2, 7])

    await applyRange(c, 7, journal.entries.length)

    expect((await c.query(`SELECT ${cols} FROM issue ORDER BY number`)).rows).toEqual(before)
    const projects = (await c.query(`SELECT id, name, key, next_number, archived_at FROM project`)).rows
    expect(projects).toHaveLength(1)
    expect(projects[0]).toMatchObject({ name: 'Bracka', key: 'BRK', next_number: 8, archived_at: null })
    const owners = (await c.query(`SELECT DISTINCT project_id FROM issue`)).rows
    expect(owners).toEqual([{ project_id: projects[0].id }])
    expect((await c.query(`SELECT count(*)::int AS n FROM issue WHERE project_id IS NULL`)).rows[0].n).toBe(0)
    expect((await c.query(`SELECT count(*)::int AS n FROM project_key_alias`)).rows[0].n).toBe(0)
    expect((await c.query(`SELECT count(*)::int AS n FROM issue_key_alias`)).rows[0].n).toBe(0)
  }, 60_000)

  it('E1: the whole journal applied on issues created before any later migration keeps their data', async () => {
    const c = await reset()
    await applyRange(c, 0, 2)
    await c.query(
      `INSERT INTO "issue" ("title","status","created_at","updated_at") VALUES ('Old', 'todo', '2025-01-01T10:00:00Z', '2025-01-02T10:00:00Z')`,
    )
    await applyRange(c, 2, journal.entries.length)
    const row = (await c.query(`SELECT i.number, i.title, i.updated_at, p.key, p.next_number FROM issue i JOIN project p ON p.id = i.project_id`)).rows[0]
    expect(row).toMatchObject({ number: 1, title: 'Old', key: 'BRK', next_number: 2 })
    expect(new Date(row.updated_at).toISOString()).toBe('2025-01-02T10:00:00.000Z')
  }, 60_000)

  it('E2: an empty database gets project BRK with next_number 1 and no issues', async () => {
    const c = await reset()
    await applyRange(c, 0, journal.entries.length)
    const projects = (await c.query(`SELECT name, key, next_number, archived_at FROM project`)).rows
    expect(projects).toEqual([{ name: 'Bracka', key: 'BRK', next_number: 1, archived_at: null }])
    expect((await c.query(`SELECT count(*)::int AS n FROM issue`)).rows[0].n).toBe(0)
  }, 60_000)

  it('E3: number and project_id are NOT NULL, number has no identity, numbers are unique per project', async () => {
    const c = await reset()
    // Only up to 0009: these inserts have no section, which migration 0012 would refuse.
    await applyRange(c, 0, 10)

    const columns = (
      await c.query(
        `SELECT column_name, is_nullable, is_identity FROM information_schema.columns WHERE table_name = 'issue' AND column_name IN ('number','project_id') ORDER BY column_name`,
      )
    ).rows
    expect(columns).toEqual([
      { column_name: 'number', is_nullable: 'NO', is_identity: 'NO' },
      { column_name: 'project_id', is_nullable: 'NO', is_identity: 'NO' },
    ])
    expect(
      (await c.query(`SELECT count(*)::int AS n FROM pg_constraint WHERE conname = 'issue_number_unique'`)).rows[0].n,
    ).toBe(0)

    const brk = (await c.query(`SELECT id FROM project WHERE key = 'BRK'`)).rows[0].id as string
    const ops = (
      await c.query(`INSERT INTO project (name, key, icon, color) VALUES ('Operations','OPS','folder','#4f46e5') RETURNING id`)
    ).rows[0].id as string
    const typeId = (await c.query(`SELECT id FROM issue_type WHERE name = 'Task'`)).rows[0].id as string
    const insert = (project: string, number: number | null, rank: string) =>
      c.query(`INSERT INTO issue (project_id, number, title, type_id, rank) VALUES ($1, $2, 'T', $3, $4)`, [
        project,
        number,
        typeId,
        rank,
      ])

    await insert(brk, 1, 'a0')
    await insert(ops, 1, 'a1') // the same number in another project
    await expect(insert(brk, 1, 'a2')).rejects.toThrow(/issue_project_number_unique_idx/)
    await expect(insert(brk, null, 'a3')).rejects.toThrow(/null value/)
    await expect(
      c.query(`INSERT INTO issue (number, title, type_id, rank) VALUES (9, 'T', $1, 'a4')`, [typeId]),
    ).rejects.toThrow(/null value/)
    // The identity is gone, so omitting the number fails instead of generating one.
    await expect(
      c.query(`INSERT INTO issue (project_id, title, type_id, rank) VALUES ($1, 'T', $2, 'a5')`, [brk, typeId]),
    ).rejects.toThrow(/null value/)
  }, 60_000)

  it('E4: the seeded project matches DEFAULT_PROJECT', async () => {
    const c = await reset()
    await applyRange(c, 0, journal.entries.length)
    const row = (await c.query(`SELECT name, key, icon, color FROM project`)).rows
    expect(row).toEqual([{ ...DEFAULT_PROJECT }])
  }, 60_000)
})

describe('migrations 0010 to 0012 (sections and multi-homing)', () => {
  const tags = journal.entries.map((e) => e.tag)

  it('the journal lists 0010 (generated), 0011_seed_sections and 0012 (generated) in order', () => {
    expect(tags.length).toBeGreaterThanOrEqual(13)
    expect(tags[10]).toMatch(/^0010_/)
    expect(tags[11]).toBe('0011_seed_sections')
    expect(tags[12]).toMatch(/^0012_/)
  })

  const issueCols = `id, project_id, number, title, description, status, type_id, parent_id, rank, priority, reporter_id, assignee_id, start_date, due_date, estimate, created_by, created_at, updated_at`

  it('E1: each project (one archived) gets one "Untitled section" at 0; root items get their own project\'s section, children null; nothing else changes', async () => {
    const c = await reset()
    await applyRange(c, 0, 10)
    const brk = (await c.query(`SELECT id FROM project WHERE key = 'BRK'`)).rows[0].id as string
    const ops = (
      await c.query(`INSERT INTO project (name, key, icon, color, archived_at) VALUES ('Operations','OPS','folder','#4f46e5', now()) RETURNING id`)
    ).rows[0].id as string
    const typeId = (await c.query(`SELECT id FROM issue_type WHERE name = 'Task'`)).rows[0].id as string
    const insert = async (project: string, number: number, title: string, rank: string, parent: string | null) =>
      (
        await c.query(
          `INSERT INTO issue (project_id, number, title, type_id, rank, parent_id, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,'2025-01-01T10:00:00Z','2025-01-02T10:00:00Z') RETURNING id`,
          [project, number, title, typeId, rank, parent],
        )
      ).rows[0].id as string
    const b1 = await insert(brk, 1, 'B root', 'a0', null)
    const b2 = await insert(brk, 2, 'B child', 'a1', b1)
    const b3 = await insert(brk, 3, 'B grandchild', 'a2', b2)
    const o1 = await insert(ops, 1, 'O root', 'a3', null)
    const o2 = await insert(ops, 2, 'O child', 'a4', o1)
    const before = (await c.query(`SELECT ${issueCols} FROM issue ORDER BY title`)).rows

    await applyRange(c, 10, journal.entries.length)

    expect((await c.query(`SELECT ${issueCols} FROM issue ORDER BY title`)).rows).toEqual(before)
    const sections = (await c.query(`SELECT id, project_id, name, position FROM project_section ORDER BY project_id`)).rows
    expect(sections).toHaveLength(2)
    expect(sections.map((s) => s.name)).toEqual(['Untitled section', 'Untitled section'])
    expect(sections.map((s) => s.position)).toEqual([0, 0])
    const sectionOf = (project: string) => sections.find((s) => s.project_id === project)!.id as string
    const rows = (await c.query(`SELECT id, section_id FROM issue`)).rows
    const sec = (id: string) => rows.find((r) => r.id === id)!.section_id
    expect(sec(b1)).toBe(sectionOf(brk))
    expect(sec(o1)).toBe(sectionOf(ops))
    expect(sec(b2)).toBeNull()
    expect(sec(b3)).toBeNull()
    expect(sec(o2)).toBeNull()
    expect(
      (await c.query(`SELECT count(*)::int AS n FROM project WHERE archived_at IS NOT NULL`)).rows[0].n,
    ).toBe(1)
    expect((await c.query(`SELECT count(*)::int AS n FROM issue_project`)).rows[0].n).toBe(0)
  }, 60_000)

  it('E2: no issues, BRK still gets its section', async () => {
    const c = await reset()
    await applyRange(c, 0, journal.entries.length)
    const rows = (
      await c.query(`SELECT s.name, s.position, p.key FROM project_section s JOIN project p ON p.id = s.project_id`)
    ).rows
    expect(rows).toEqual([{ name: 'Untitled section', position: 0, key: 'BRK' }])
    expect((await c.query(`SELECT count(*)::int AS n FROM issue`)).rows[0].n).toBe(0)
  }, 60_000)

  it('E3: the database refuses a root item without a section, a child with one, a section in use being deleted, and the same item added to a project twice', async () => {
    const c = await reset()
    await applyRange(c, 0, 13) // stops before 0013: later migrations need every project to have a scheme
    const brk = (await c.query(`SELECT id FROM project WHERE key = 'BRK'`)).rows[0].id as string
    const sectionId = (await c.query(`SELECT id FROM project_section WHERE project_id = $1`, [brk])).rows[0].id as string
    const ops = (
      await c.query(`INSERT INTO project (name, key, icon, color) VALUES ('Operations','OPS','folder','#4f46e5') RETURNING id`)
    ).rows[0].id as string
    const opsSection = (
      await c.query(`INSERT INTO project_section (project_id, name, position) VALUES ($1,'Main',0) RETURNING id`, [ops])
    ).rows[0].id as string
    const typeId = (await c.query(`SELECT id FROM issue_type WHERE name = 'Task'`)).rows[0].id as string
    const insert = (number: number, rank: string, parent: string | null, section: string | null) =>
      c.query(
        `INSERT INTO issue (project_id, number, title, type_id, rank, parent_id, section_id) VALUES ($1,$2,'T',$3,$4,$5,$6) RETURNING id`,
        [brk, number, typeId, rank, parent, section],
      )

    await expect(insert(1, 'a0', null, null)).rejects.toThrow(/issue_section_root_chk/)
    const root = (await insert(1, 'a0', null, sectionId)).rows[0].id as string
    await expect(insert(2, 'a1', root, sectionId)).rejects.toThrow(/issue_section_root_chk/)
    expect((await insert(2, 'a1', root, null)).rowCount).toBe(1)

    await expect(c.query(`DELETE FROM project_section WHERE id = $1`, [sectionId])).rejects.toThrow(/foreign key/)

    await c.query(`INSERT INTO issue_project (issue_id, project_id, section_id, rank) VALUES ($1,$2,$3,'b0')`, [root, ops, opsSection])
    await expect(
      c.query(`INSERT INTO issue_project (issue_id, project_id, section_id, rank) VALUES ($1,$2,$3,'b1')`, [root, ops, opsSection]),
    ).rejects.toThrow(/issue_project_issue_id_project_id_pk/)
    await expect(c.query(`DELETE FROM project_section WHERE id = $1`, [opsSection])).rejects.toThrow(/foreign key/)
    // A rank used by another extra row is refused too.
    const other = (await insert(3, 'a2', null, sectionId)).rows[0].id as string
    await expect(
      c.query(`INSERT INTO issue_project (issue_id, project_id, section_id, rank) VALUES ($1,$2,$3,'b0')`, [other, ops, opsSection]),
    ).rejects.toThrow(/issue_project_rank_unique_idx/)
  }, 60_000)
})

describe('migrations 0013 to 0015 (hierarchy schemes)', () => {
  const tags = journal.entries.map((e) => e.tag)
  // Rows as JSON without the new column, so "nothing else changed" is one comparison.
  const snapshot = async (c: Client, table: string, order: string) =>
    (await c.query(`SELECT to_jsonb(t) - 'scheme_id' AS row FROM "${table}" t ORDER BY ${order}`)).rows.map((r) => r.row)

  it('the journal lists 0013 (generated), 0014_seed_hierarchy_scheme and 0015 (generated) in order', () => {
    expect(tags.length).toBeGreaterThanOrEqual(16)
    expect(tags[13]).toMatch(/^0013_/)
    expect(tags[14]).toBe('0014_seed_hierarchy_scheme')
    expect(tags[15]).toMatch(/^0015_/)
  })

  it('E1: customized levels and types, two projects (one archived) and linked issues -> one default strict scheme; every level and project points to it; nothing else changes', async () => {
    const c = await reset()
    await applyRange(c, 0, 13)
    // Customize: rename a level, add a level and two types, change a default.
    await c.query(`UPDATE hierarchy_level SET name = 'Initiative' WHERE name = 'Epic'`)
    const lvl = (
      await c.query(`INSERT INTO hierarchy_level (name, position) VALUES ('Check', 3) RETURNING id`)
    ).rows[0].id as string
    await c.query(`INSERT INTO issue_type (level_id, name, icon, color, position, is_default) VALUES ($1,'Chore','flag','#112233',0,false)`, [lvl])
    await c.query(`UPDATE issue_type SET color = '#abcdef' WHERE name = 'Bug'`)
    const brk = (await c.query(`SELECT id FROM project WHERE key = 'BRK'`)).rows[0].id as string
    const ops = (
      await c.query(`INSERT INTO project (name, key, icon, color, archived_at) VALUES ('Operations','OPS','folder','#4f46e5', now()) RETURNING id`)
    ).rows[0].id as string
    const sectionOf = async (p: string) => (await c.query(`SELECT id FROM project_section WHERE project_id = $1`, [p])).rows[0]?.id as string | undefined
    const opsSection = (
      await c.query(`INSERT INTO project_section (project_id, name, position) VALUES ($1,'Main',0) RETURNING id`, [ops])
    ).rows[0].id as string
    const type = async (name: string) => (await c.query(`SELECT id FROM issue_type WHERE name = $1`, [name])).rows[0].id as string
    const insert = async (project: string, number: number, title: string, typeName: string, rank: string, parent: string | null, section: string | null) =>
      (
        await c.query(
          `INSERT INTO issue (project_id, number, title, type_id, rank, parent_id, section_id, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,'2025-01-01T10:00:00Z','2025-01-02T10:00:00Z') RETURNING id`,
          [project, number, title, await type(typeName), rank, parent, section],
        )
      ).rows[0].id as string
    const e = await insert(brk, 1, 'Epic', 'Epic', 'a0', null, (await sectionOf(brk))!)
    const s = await insert(brk, 2, 'Story', 'Story', 'a1', e, null)
    await insert(brk, 3, 'Sub', 'Sub-task', 'a2', s, null)
    await insert(ops, 1, 'Ops task', 'Task', 'a3', null, opsSection)

    const tables: [string, string][] = [
      ['hierarchy_level', 'id'],
      ['issue_type', 'id'],
      ['project', 'key'],
      ['issue', 'title'],
      ['project_section', 'id'],
    ]
    const before: Record<string, unknown[]> = {}
    for (const [table, order] of tables) before[table] = await snapshot(c, table, order)

    // Up to 0015 only: 0016 adds columns to issue, and this snapshot compares whole rows.
    await applyRange(c, 13, 16)

    for (const [table, order] of tables) expect(await snapshot(c, table, order), table).toEqual(before[table])
    const schemes = (await c.query(`SELECT id, name, mode, max_depth, depth_labels, is_default FROM hierarchy_scheme`)).rows
    expect(schemes).toEqual([
      { id: schemes[0].id, name: 'Default (Jira-style)', mode: 'strict', max_depth: null, depth_labels: [], is_default: true },
    ])
    expect((await c.query(`SELECT count(*)::int AS n FROM hierarchy_level WHERE scheme_id = $1`, [schemes[0].id])).rows[0].n).toBe(4)
    expect((await c.query(`SELECT count(*)::int AS n FROM hierarchy_level WHERE scheme_id IS NULL`)).rows[0].n).toBe(0)
    expect((await c.query(`SELECT count(*)::int AS n FROM project WHERE scheme_id = $1`, [schemes[0].id])).rows[0].n).toBe(2)
    expect((await c.query(`SELECT count(*)::int AS n FROM project WHERE archived_at IS NOT NULL`)).rows[0].n).toBe(1)
  }, 60_000)

  it('E2: no issues -> same result; the seeded scheme and hierarchy match DEFAULT_SCHEME_NAME and DEFAULT_HIERARCHY', async () => {
    const c = await reset()
    await applyRange(c, 0, journal.entries.length)
    const schemes = (await c.query(`SELECT id, name, mode, is_default FROM hierarchy_scheme`)).rows
    expect(schemes).toEqual([{ id: schemes[0].id, name: DEFAULT_SCHEME_NAME, mode: 'strict', is_default: true }])
    expect((await c.query(`SELECT count(*)::int AS n FROM issue`)).rows[0].n).toBe(0)
    const levels = (await c.query(`SELECT id, name, position FROM hierarchy_level WHERE scheme_id = $1 ORDER BY position`, [schemes[0].id])).rows
    const types = (await c.query(`SELECT level_id, name, icon, color, is_default FROM issue_type ORDER BY position`)).rows
    expect(
      levels.map((l) => ({
        name: l.name,
        types: types
          .filter((t) => t.level_id === l.id)
          .map((t) => ({ name: t.name, icon: t.icon, color: t.color, isDefault: t.is_default })),
      })),
    ).toEqual(DEFAULT_HIERARCHY.map((l) => ({ name: l.name, types: l.types.map((t) => ({ ...t })) })))
    const projects = (await c.query(`SELECT key, scheme_id FROM project`)).rows
    expect(projects).toEqual([{ key: DEFAULT_PROJECT.key, scheme_id: schemes[0].id }])
  }, 60_000)

  it('E3: the database refuses a level or project without a scheme, deleting a used scheme, and a max_depth of 0 or 51', async () => {
    const c = await reset()
    await applyRange(c, 0, journal.entries.length)
    const scheme = (await c.query(`SELECT id FROM hierarchy_scheme WHERE is_default`)).rows[0].id as string
    await expect(c.query(`INSERT INTO hierarchy_level (name, position) VALUES ('Orphan', 9)`)).rejects.toThrow(/scheme_id/)
    await expect(c.query(`INSERT INTO project (name, key, icon, color) VALUES ('No scheme','NOS','folder','#4f46e5')`)).rejects.toThrow(/scheme_id/)
    // A scheme a project uses can't be deleted; an unused one can, and takes its levels with it.
    await expect(c.query(`DELETE FROM hierarchy_scheme WHERE id = $1`, [scheme])).rejects.toThrow(/foreign key/)
    const spare = (await c.query(`INSERT INTO hierarchy_scheme (name) VALUES ('Spare') RETURNING id`)).rows[0].id as string
    await c.query(`INSERT INTO hierarchy_level (scheme_id, name, position) VALUES ($1,'Only',0)`, [spare])
    await c.query(`DELETE FROM hierarchy_scheme WHERE id = $1`, [spare])
    expect((await c.query(`SELECT count(*)::int AS n FROM hierarchy_level WHERE name = 'Only'`)).rows[0].n).toBe(0)
    // max_depth is null or 1 to 50.
    for (const bad of [0, 51, -1]) {
      await expect(c.query(`INSERT INTO hierarchy_scheme (name, max_depth) VALUES ('Deep', $1)`, [bad])).rejects.toThrow(/hierarchy_scheme_max_depth_chk/)
    }
    for (const good of [null, 1, 50]) {
      expect((await c.query(`INSERT INTO hierarchy_scheme (name, max_depth) VALUES ('D' || coalesce($1::int::text, 'null'), $1::int)`, [good])).rowCount).toBe(1)
    }
    await expect(c.query(`INSERT INTO hierarchy_scheme (name, mode) VALUES ('Odd', 'wild')`)).rejects.toThrow(/hierarchy_mode/)
  }, 60_000)
})

describe('migrations 0016 to 0018 (issue path and depth)', () => {
  const tags = journal.entries.map((e) => e.tag)

  it('the journal lists 0016 (generated), 0017_backfill_issue_paths (custom) and 0018 (generated) in order', () => {
    expect(tags[16]).toMatch(/^0016_/)
    expect(tags[17]).toBe('0017_backfill_issue_paths')
    expect(tags[18]).toMatch(/^0018_/)
  })

  it('E1: trees of several depths in two projects (one archived) and childless issues -> path and depth match parent_id; every other column is unchanged, updated_at included', async () => {
    const c = await reset()
    await applyRange(c, 0, 16)
    const brk = (await c.query(`SELECT id FROM project WHERE key = 'BRK'`)).rows[0].id as string
    const ops = (
      await c.query(`INSERT INTO project (name, key, icon, color, archived_at, scheme_id) VALUES ('Operations','OPS','folder','#4f46e5', now(), (SELECT id FROM hierarchy_scheme WHERE is_default)) RETURNING id`)
    ).rows[0].id as string
    const typeId = (await c.query(`SELECT id FROM issue_type WHERE name = 'Task'`)).rows[0].id as string
    const sectionOf = async (p: string) => (await c.query(`SELECT id FROM project_section WHERE project_id = $1`, [p])).rows[0]?.id as string | undefined
    const opsSection = (
      await c.query(`INSERT INTO project_section (project_id, name, position) VALUES ($1,'Main',0) RETURNING id`, [ops])
    ).rows[0].id as string
    const sections: Record<string, string> = { [brk]: (await sectionOf(brk))!, [ops]: opsSection }
    let rank = 0
    const insert = async (project: string, number: number, title: string, parent: string | null) =>
      (
        await c.query(
          `INSERT INTO issue (project_id, number, title, type_id, rank, parent_id, section_id, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,'2025-01-01T10:00:00Z','2025-01-02T10:00:00Z') RETURNING id`,
          [project, number, title, typeId, `a${rank++}`, parent, parent ? null : sections[project]],
        )
      ).rows[0].id as string
    // BRK: a 5-level chain with a side branch, a childless top-level issue; OPS: a 3-level tree.
    const a = await insert(brk, 1, 'A', null)
    const b = await insert(brk, 2, 'B', a)
    const cc = await insert(brk, 3, 'C', b)
    const d = await insert(brk, 4, 'D', cc)
    await insert(brk, 5, 'E', d)
    await insert(brk, 6, 'Side', b)
    await insert(brk, 7, 'Lonely', null)
    const o1 = await insert(ops, 1, 'O1', null)
    const o2 = await insert(ops, 2, 'O2', o1)
    await insert(ops, 3, 'O3', o2)
    await insert(ops, 4, 'O4', o1)

    const before = (await c.query(`SELECT to_jsonb(t) AS row FROM issue t ORDER BY title`)).rows.map((r) => r.row)
    // Stops at 0018: from 0019 on, issues have a status_id column (workflows).
    await applyRange(c, 16, 19)

    const after = (await c.query(`SELECT to_jsonb(t) - 'depth' - 'path' AS row FROM issue t ORDER BY title`)).rows.map((r) => r.row)
    expect(after).toEqual(before)
    const rows = (await c.query(`SELECT title, depth, path::text[] AS path, parent_id FROM issue ORDER BY title`)).rows
    const id = (title: string) => before.find((r) => r.title === title).id as string
    const expectPos = (title: string, ancestors: string[]) => {
      const row = rows.find((r) => r.title === title)
      expect(row.path, title).toEqual(ancestors.map(id))
      expect(row.depth, title).toBe(ancestors.length)
    }
    expectPos('A', [])
    expectPos('B', ['A'])
    expectPos('C', ['A', 'B'])
    expectPos('D', ['A', 'B', 'C'])
    expectPos('E', ['A', 'B', 'C', 'D'])
    expectPos('Side', ['A', 'B'])
    expectPos('Lonely', [])
    expectPos('O1', [])
    expectPos('O2', ['O1'])
    expectPos('O3', ['O1', 'O2'])
    expectPos('O4', ['O1'])
  }, 60_000)

  it('E2: no issues -> the migrations succeed and the columns and checks exist', async () => {
    const c = await reset()
    await applyRange(c, 0, journal.entries.length)
    expect((await c.query(`SELECT count(*)::int AS n FROM issue`)).rows[0].n).toBe(0)
    const names = (await c.query(`SELECT conname FROM pg_constraint WHERE conrelid = 'issue'::regclass`)).rows.map((r) => r.conname)
    expect(names).toEqual(expect.arrayContaining(['issue_path_depth_chk', 'issue_path_parent_chk']))
    const idx = (await c.query(`SELECT indexdef FROM pg_indexes WHERE indexname = 'issue_path_idx'`)).rows
    expect(idx[0].indexdef).toMatch(/gin/i)
  }, 60_000)

  it('E3: a parent_id without its path, a wrong depth, or a path that does not end in the parent is refused', async () => {
    const c = await reset()
    // Stops at 0018: from 0019 on, issues need a status_id (workflows).
    await applyRange(c, 0, 19)
    const brk = (await c.query(`SELECT id FROM project WHERE key = 'BRK'`)).rows[0].id as string
    const typeId = (await c.query(`SELECT id FROM issue_type WHERE name = 'Task'`)).rows[0].id as string
    const section = (await c.query(`SELECT id FROM project_section WHERE project_id = $1`, [brk])).rows[0].id as string
    const insert = async (n: number, parent: string | null, path: string[], depth: number) =>
      c.query(`INSERT INTO issue (project_id, number, title, type_id, rank, parent_id, section_id, path, depth) VALUES ($1,$2,'T',$3,$4,$5,$6,$7::uuid[],$8) RETURNING id`, [brk, n, typeId, `a${n}`, parent, parent ? null : section, path, depth])
    const root = (await insert(1, null, [], 0)).rows[0].id as string
    const other = (await insert(2, null, [], 0)).rows[0].id as string
    const child = (await insert(3, root, [root], 1)).rows[0].id as string

    // parent_id without the path (the defaults)
    await expect(c.query(`INSERT INTO issue (project_id, number, title, type_id, rank, parent_id) VALUES ($1,4,'T',$2,'a4',$3)`, [brk, typeId, root])).rejects.toThrow(/issue_path_parent_chk/)
    // wrong depth
    await expect(insert(5, root, [root], 3)).rejects.toThrow(/issue_path_depth_chk/)
    // a path that doesn't end in the parent
    await expect(insert(6, root, [other], 1)).rejects.toThrow(/issue_path_parent_chk/)
    // a path on an issue without a parent
    await expect(insert(7, null, [root], 1)).rejects.toThrow(/issue_path_parent_chk/)
    // changing parent_id alone on an existing row
    await expect(c.query(`UPDATE issue SET parent_id = $1 WHERE id = $2`, [other, child])).rejects.toThrow(/issue_path_parent_chk/)
    await expect(c.query(`UPDATE issue SET parent_id = NULL WHERE id = $1`, [child])).rejects.toThrow(/issue_path_/)
    // a consistent write is fine
    await c.query(`UPDATE issue SET parent_id = $1, path = $2::uuid[], depth = 1 WHERE id = $3`, [other, [other], child])
  }, 60_000)
})

describe('migrations 0019 to 0021 (workflows)', () => {
  const tags = journal.entries.map((e) => e.tag)

  it('the journal lists 0019 (generated), 0020_seed_default_workflow (custom) and 0021 (generated) in order', () => {
    expect(tags[19]).toMatch(/^0019_/)
    expect(tags[20]).toBe('0020_seed_default_workflow')
    expect(tags[21]).toMatch(/^0021_/)
  })

  async function seedBefore(c: Client, withIssues: boolean) {
    await applyRange(c, 0, 19)
    if (!withIssues) return null
    const brk = (await c.query(`SELECT id FROM project WHERE key = 'BRK'`)).rows[0].id as string
    const ops = (
      await c.query(`INSERT INTO project (name, key, icon, color, archived_at, scheme_id) VALUES ('Operations','OPS','folder','#4f46e5', now(), (SELECT id FROM hierarchy_scheme WHERE is_default)) RETURNING id`)
    ).rows[0].id as string
    const opsSection = (await c.query(`INSERT INTO project_section (project_id, name, position) VALUES ($1,'Main',0) RETURNING id`, [ops])).rows[0].id as string
    const brkSection = (await c.query(`SELECT id FROM project_section WHERE project_id = $1`, [brk])).rows[0].id as string
    const typeId = (await c.query(`SELECT id FROM issue_type WHERE name = 'Task'`)).rows[0].id as string
    let n = 0
    const insert = async (project: string, section: string, title: string, status: string) =>
      c.query(
        `INSERT INTO issue (project_id, number, title, type_id, rank, section_id, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,'2025-01-01T10:00:00Z','2025-01-02T10:00:00Z')`,
        [project, ++n, title, typeId, `a${n}`, section, status],
      )
    await insert(brk, brkSection, 'B todo', 'todo')
    await insert(brk, brkSection, 'B progress', 'in_progress')
    await insert(brk, brkSection, 'B done', 'done')
    await insert(ops, opsSection, 'O todo', 'todo')
    await insert(ops, opsSection, 'O done', 'done')
    return { brk, ops }
  }

  it('E1: items in all three statuses in two projects (one archived) -> one default workflow, matching statuses, completed_at = updated_at for done items, every other value unchanged', async () => {
    const c = await reset()
    await seedBefore(c, true)
    const before = (await c.query(`SELECT to_jsonb(t) AS row FROM issue t ORDER BY title`)).rows.map((r) => r.row)
    const projectsBefore = (await c.query(`SELECT to_jsonb(t) - 'workflow_id' AS row FROM project t ORDER BY key`)).rows.map((r) => r.row)
    await applyRange(c, 19, journal.entries.length)

    const workflows = (await c.query(`SELECT id, name, is_default FROM workflow`)).rows
    expect(workflows).toHaveLength(1)
    expect(workflows[0]).toMatchObject({ name: 'Default', is_default: true })
    const statuses = (await c.query(`SELECT name, category, color, position FROM workflow_status ORDER BY position`)).rows
    expect(statuses).toEqual([
      { name: 'To do', category: 'todo', color: '#475569', position: 0 },
      { name: 'In progress', category: 'in_progress', color: '#2563eb', position: 1 },
      { name: 'Done', category: 'done', color: '#16a34a', position: 2 },
    ])
    const projects = (await c.query(`SELECT workflow_id FROM project`)).rows
    expect(projects).toHaveLength(2)
    expect(projects.every((p) => p.workflow_id === workflows[0].id)).toBe(true)

    const rows = (
      await c.query(`SELECT i.title, i.status::text AS old, s.category::text AS category, i.completed_at, i.updated_at FROM issue i JOIN workflow_status s ON s.id = i.status_id ORDER BY i.title`)
    ).rows
    expect(rows).toHaveLength(5)
    for (const row of rows) {
      expect(row.category).toBe(row.old)
      if (row.old === 'done') expect(row.completed_at.toISOString()).toBe(row.updated_at.toISOString())
      else expect(row.completed_at).toBeNull()
    }
    const after = (await c.query(`SELECT to_jsonb(t) - 'status_id' - 'completed_at' AS row FROM issue t ORDER BY title`)).rows.map((r) => r.row)
    expect(after).toEqual(before)
    const projectsAfter = (await c.query(`SELECT to_jsonb(t) - 'workflow_id' AS row FROM project t ORDER BY key`)).rows.map((r) => r.row)
    expect(projectsAfter).toEqual(projectsBefore)
  }, 60_000)

  it('E2: no issues -> the same workflow, and the seed matches DEFAULT_WORKFLOW_NAME and DEFAULT_STATUSES', async () => {
    const c = await reset()
    await seedBefore(c, false)
    await applyRange(c, 19, journal.entries.length)
    const workflows = (await c.query(`SELECT id, name, is_default FROM workflow`)).rows
    expect(workflows).toHaveLength(1)
    expect(workflows[0].name).toBe(DEFAULT_WORKFLOW_NAME)
    expect(workflows[0].is_default).toBe(true)
    const statuses = (await c.query(`SELECT name, category, color FROM workflow_status ORDER BY position`)).rows
    expect(statuses).toEqual(DEFAULT_STATUSES.map((s) => ({ name: s.name, category: s.category, color: s.color })))
    expect((await c.query(`SELECT workflow_id FROM project WHERE key = 'BRK'`)).rows[0].workflow_id).toBe(workflows[0].id)
    expect((await c.query(`SELECT count(*)::int AS n FROM issue`)).rows[0].n).toBe(0)
  }, 60_000)

  it('E3: afterwards a project without a workflow, an issue without a status, and deleting a workflow or status in use are refused', async () => {
    const c = await reset()
    await seedBefore(c, true)
    await applyRange(c, 19, journal.entries.length)
    await expect(
      c.query(`INSERT INTO project (name, key, icon, color, scheme_id) VALUES ('NoWf','NWF','folder','#4f46e5', (SELECT id FROM hierarchy_scheme WHERE is_default))`),
    ).rejects.toThrow(/workflow_id/)
    const brk = (await c.query(`SELECT id FROM project WHERE key = 'BRK'`)).rows[0].id as string
    const typeId = (await c.query(`SELECT id FROM issue_type WHERE name = 'Task'`)).rows[0].id as string
    const section = (await c.query(`SELECT id FROM project_section WHERE project_id = $1`, [brk])).rows[0].id as string
    await expect(
      c.query(`INSERT INTO issue (project_id, number, title, type_id, rank, section_id) VALUES ($1, 99, 'T', $2, 'zz', $3)`, [brk, typeId, section]),
    ).rejects.toThrow(/status_id/)
    await expect(c.query(`DELETE FROM workflow`)).rejects.toThrow(/foreign key/)
    await expect(c.query(`DELETE FROM workflow_status WHERE category = 'todo'`)).rejects.toThrow(/foreign key/)
    const spare = (await c.query(`INSERT INTO workflow (name) VALUES ('Spare') RETURNING id`)).rows[0].id as string
    await c.query(`INSERT INTO workflow_status (workflow_id, name, category, color, position) VALUES ($1,'X','todo','#000000',0)`, [spare])
    await c.query(`DELETE FROM workflow WHERE id = $1`, [spare])
    expect((await c.query(`SELECT count(*)::int AS n FROM workflow_status WHERE name = 'X'`)).rows[0].n).toBe(0)
    expect((await c.query(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'issue' AND column_name = 'status'`)).rows[0].n).toBe(1)
  }, 60_000)
})

describe('migration 0022 (workflow transitions)', () => {
  const tags = journal.entries.map((e) => e.tag)

  it('the journal lists 0022 (generated) after 0021', () => {
    expect(tags[22]).toMatch(/^0022_/)
  })

  it('E1: workflows, statuses and issues exist -> every workflow has the rule off and no transitions; every other value is unchanged', async () => {
    const c = await reset()
    await applyRange(c, 0, 22)
    const brk = (await c.query(`SELECT id FROM project WHERE key = 'BRK'`)).rows[0].id as string
    const section = (await c.query(`SELECT id FROM project_section WHERE project_id = $1`, [brk])).rows[0].id as string
    const typeId = (await c.query(`SELECT id FROM issue_type WHERE name = 'Task'`)).rows[0].id as string
    const wf = (await c.query(`SELECT id FROM workflow WHERE is_default`)).rows[0].id as string
    const extra = (await c.query(`INSERT INTO workflow (name) VALUES ('Second') RETURNING id`)).rows[0].id as string
    await c.query(`INSERT INTO workflow_status (workflow_id, name, category, color, position) VALUES ($1,'Open','todo','#000000',0), ($1,'Closed','done','#111111',1)`, [extra])
    const todo = (await c.query(`SELECT id FROM workflow_status WHERE workflow_id = $1 AND category = 'todo'`, [wf])).rows[0].id as string
    const done = (await c.query(`SELECT id FROM workflow_status WHERE workflow_id = $1 AND category = 'done'`, [wf])).rows[0].id as string
    await c.query(
      `INSERT INTO issue (project_id, number, title, type_id, rank, section_id, status_id, completed_at) VALUES
        ($1,1,'One',$2,'a1',$3,$4,null), ($1,2,'Two',$2,'a2',$3,$5,now())`,
      [brk, typeId, section, todo, done],
    )
    const snapshot = async () => ({
      workflows: (await c.query(`SELECT to_jsonb(t) - 'enforce_transitions' AS row FROM workflow t ORDER BY name`)).rows.map((r) => r.row),
      statuses: (await c.query(`SELECT to_jsonb(t) AS row FROM workflow_status t ORDER BY workflow_id, position`)).rows.map((r) => r.row),
      issues: (await c.query(`SELECT to_jsonb(t) AS row FROM issue t ORDER BY number`)).rows.map((r) => r.row),
      projects: (await c.query(`SELECT to_jsonb(t) AS row FROM project t ORDER BY key`)).rows.map((r) => r.row),
    })
    const before = await snapshot()
    await applyRange(c, 22, journal.entries.length)
    expect(await snapshot()).toEqual(before)
    const flags = (await c.query(`SELECT enforce_transitions FROM workflow`)).rows
    expect(flags).toHaveLength(2)
    expect(flags.every((r) => r.enforce_transitions === false)).toBe(true)
    expect((await c.query(`SELECT count(*)::int AS n FROM workflow_transition`)).rows[0].n).toBe(0)
  }, 60_000)

  it('the migration only adds (no DROP, DELETE, UPDATE or TRUNCATE)', () => {
    const sql = statements(tags[22]).join('\n')
    expect(sql.replace(/ON (DELETE|UPDATE) (cascade|no action)/gi, '')).not.toMatch(/DROP|DELETE|UPDATE|TRUNCATE|INSERT/i)
  })
})
