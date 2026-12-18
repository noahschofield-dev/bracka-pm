import { asc, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { ISSUE_STATUSES, type Issue, type IssueRollup } from '../../shared/issue.ts'
import { db } from '../db/index.ts'
import { issue } from '../db/schema.ts'
import { getAncestors, getRollups, rankOrder } from '../hierarchy/queries.ts'
import {
  checkIssueUpdate,
  planMove,
  rankForNewIssue,
  resolveCreateType,
  ruleErrorResponse,
  validationErrorResponse,
  withHierarchyLock,
} from '../hierarchy/rules.ts'
import { requireAuth, type AuthEnv } from '../middleware/requireAuth.ts'

const createBody = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  description: z.string().trim().max(5000).optional(),
  status: z.enum(ISSUE_STATUSES).default('todo'),
  typeId: z.uuid('Invalid issue type id').optional(),
  parentId: z.uuid('Invalid parent id').optional(),
})

const updateBody = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().max(5000).nullable(),
    status: z.enum(ISSUE_STATUSES),
    typeId: z.uuid('Invalid issue type id'),
    parentId: z.uuid('Invalid parent id').nullable(),
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Nothing to update')

const moveBody = z
  .object({
    parentId: z.uuid('Invalid parent id').nullable().optional(),
    beforeId: z.uuid('Invalid issue id').optional(),
    afterId: z.uuid('Invalid issue id').optional(),
  })
  .refine((body) => !(body.beforeId && body.afterId), 'Give beforeId or afterId, not both')
  .refine(
    (body) => body.parentId !== undefined || body.beforeId !== undefined || body.afterId !== undefined,
    'Nothing to move',
  )

function toIssue(row: typeof issue.$inferSelect, rollup: IssueRollup | null): Issue {
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    description: row.description,
    status: row.status,
    typeId: row.typeId,
    parentId: row.parentId,
    rank: row.rank,
    rollup,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

/** One issue with its roll-up, for single-issue responses. */
async function withRollup(row: typeof issue.$inferSelect): Promise<Issue> {
  const rollups = await getRollups(db, [row.id])
  return toIssue(row, rollups.get(row.id) ?? null)
}

export const issuesRoutes = new Hono<AuthEnv>()
  .use(requireAuth)

  // List all issues in rank order (oldest first for issues that have never been moved).
  .get('/', async (c) => {
    const rows = await db.select().from(issue).orderBy(rankOrder, asc(issue.number))
    const rollups = await getRollups(db)
    return c.json({ issues: rows.map((row) => toIssue(row, rollups.get(row.id) ?? null)) })
  })

  // Create an issue. Without typeId it gets the default type (or the first type below the parent).
  .post('/', async (c) => {
    const parsed = createBody.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return validationErrorResponse(c, parsed.error)

    const { title, description, status, typeId, parentId } = parsed.data
    try {
      const row = await withHierarchyLock(async (tx) => {
        const resolved = await resolveCreateType(tx, { typeId, parentId })
        const rank = await rankForNewIssue(tx)
        const [created] = await tx
          .insert(issue)
          .values({
            title,
            description: description || null,
            status,
            typeId: resolved.typeId,
            parentId: resolved.parentId,
            rank,
            createdBy: c.get('user').id,
          })
          .returning()
        return created
      })
      return c.json({ issue: toIssue(row, null) }, 201)
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // Update title, description, status, type and/or parent (the board uses this when a card is dragged).
  .patch('/:id', async (c) => {
    const id = c.req.param('id')
    if (!z.uuid().safeParse(id).success) return c.json({ error: 'Not found' }, 404)

    const parsed = updateBody.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return validationErrorResponse(c, parsed.error)

    // Title, description and status changes don't touch the tree, so they skip the lock.
    if (parsed.data.typeId === undefined && parsed.data.parentId === undefined) {
      const [row] = await db.update(issue).set(parsed.data).where(eq(issue.id, id)).returning()
      if (!row) return c.json({ error: 'Not found' }, 404)
      return c.json({ issue: await withRollup(row) })
    }

    try {
      const row = await withHierarchyLock(async (tx) => {
        await checkIssueUpdate(tx, id, { typeId: parsed.data.typeId, parentId: parsed.data.parentId })
        const [updated] = await tx.update(issue).set(parsed.data).where(eq(issue.id, id)).returning()
        return updated
      })
      return c.json({ issue: await withRollup(row) })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // Re-parent and/or reorder: place the issue next to a sibling in the global rank order.
  .post('/:id/move', async (c) => {
    const id = c.req.param('id')
    if (!z.uuid().safeParse(id).success) return c.json({ error: 'Not found' }, 404)

    const parsed = moveBody.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return validationErrorResponse(c, parsed.error)

    try {
      const row = await withHierarchyLock(async (tx) => {
        const plan = await planMove(tx, id, parsed.data)
        const [updated] = await tx
          .update(issue)
          .set({ parentId: plan.parentId, rank: plan.rank })
          .where(eq(issue.id, id))
          .returning()
        return updated
      })
      return c.json({ issue: await withRollup(row) })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // Direct children, in rank order.
  .get('/:id/children', async (c) => {
    const id = c.req.param('id')
    if (!z.uuid().safeParse(id).success) return c.json({ error: 'Not found' }, 404)
    const [parent] = await db.select({ id: issue.id }).from(issue).where(eq(issue.id, id))
    if (!parent) return c.json({ error: 'Not found' }, 404)

    const rows = await db.select().from(issue).where(eq(issue.parentId, id)).orderBy(rankOrder, asc(issue.number))
    const rollups = await getRollups(db, rows.map((row) => row.id))
    return c.json({ issues: rows.map((row) => toIssue(row, rollups.get(row.id) ?? null)) })
  })

  // The parent chain, root first, excluding the issue itself.
  .get('/:id/ancestors', async (c) => {
    const id = c.req.param('id')
    if (!z.uuid().safeParse(id).success) return c.json({ error: 'Not found' }, 404)
    const [found] = await db.select({ id: issue.id }).from(issue).where(eq(issue.id, id))
    if (!found) return c.json({ error: 'Not found' }, 404)

    const rows = await getAncestors(db, id)
    const rollups = await getRollups(db, rows.map((row) => row.id))
    return c.json({ issues: rows.map((row) => toIssue(row, rollups.get(row.id) ?? null)) })
  })

