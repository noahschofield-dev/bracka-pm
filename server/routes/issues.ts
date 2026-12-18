import { asc, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { ISSUE_STATUSES, type Issue } from '../../shared/issue.ts'
import { db } from '../db/index.ts'
import { issue } from '../db/schema.ts'
import { requireAuth, type AuthEnv } from '../middleware/requireAuth.ts'

const createBody = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  description: z.string().trim().max(5000).optional(),
  status: z.enum(ISSUE_STATUSES).default('todo'),
})

const updateBody = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().max(5000).nullable(),
    status: z.enum(ISSUE_STATUSES),
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Nothing to update')

function toIssue(row: typeof issue.$inferSelect): Issue {
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    description: row.description,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export const issuesRoutes = new Hono<AuthEnv>()
  .use(requireAuth)

  // List all issues, oldest first.
  .get('/', async (c) => {
    const rows = await db.select().from(issue).orderBy(asc(issue.number))
    return c.json({ issues: rows.map(toIssue) })
  })

  // Create an issue.
  .post('/', async (c) => {
    const parsed = createBody.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: parsed.error.issues[0].message }, 400)

    const { title, description, status } = parsed.data
    const [row] = await db
      .insert(issue)
      .values({ title, description: description || null, status, createdBy: c.get('user').id })
      .returning()
    return c.json({ issue: toIssue(row) }, 201)
  })

  // Update title, description and/or status (the board uses this when a card is dragged).
  .patch('/:id', async (c) => {
    const id = c.req.param('id')
    if (!z.uuid().safeParse(id).success) return c.json({ error: 'Not found' }, 404)

    const parsed = updateBody.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: parsed.error.issues[0].message }, 400)

    const [row] = await db.update(issue).set(parsed.data).where(eq(issue.id, id)).returning()
    if (!row) return c.json({ error: 'Not found' }, 404)
    return c.json({ issue: toIssue(row) })
  })
