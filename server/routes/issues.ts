import { asc, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import {
  DEFAULT_PRIORITY,
  ESTIMATE_MAX,
  ISSUE_PRIORITIES,
  ISSUE_STATUSES,
  ISSUE_TITLE_MAX,
  LABELS_PER_ISSUE_MAX,
  LABEL_NAME_MAX,
  type Issue,
  type IssueRollup,
} from '../../shared/issue.ts'
import { DESCRIPTION_FORMATS, DESCRIPTION_INPUT_MAX } from '../../shared/richText.ts'
import { db } from '../db/index.ts'
import { issue } from '../db/schema.ts'
import { getAncestors, getRollups, rankOrder } from '../hierarchy/queries.ts'
import {
  checkIssueUpdate,
  HierarchyRuleError,
  planMove,
  rankForNewIssue,
  resolveCreateType,
  ruleErrorResponse,
  validationErrorResponse,
  withHierarchyLock,
  type Tx,
} from '../hierarchy/rules.ts'
import { normalizeDescription } from '../issues/description.ts'
import {
  DATE_ORDER_MESSAGE,
  assertDateOrder,
  assertUserExists,
  getLabelsByIssue,
  setIssueLabels,
} from '../issues/fields.ts'
import { requireAuth, type AuthEnv } from '../middleware/requireAuth.ts'

const userIdSchema = z.string('Invalid user id').trim().min(1, 'Invalid user id').max(255, 'Invalid user id')
const dateSchema = z.iso.date('Use a valid date like 2026-12-31')
const ESTIMATE_MESSAGE = `Estimate must be a whole number from 0 to ${ESTIMATE_MAX}`
const estimateSchema = z
  .number(ESTIMATE_MESSAGE)
  .int(ESTIMATE_MESSAGE)
  .min(0, ESTIMATE_MESSAGE)
  .max(ESTIMATE_MAX, ESTIMATE_MESSAGE)
const labelsSchema = z
  .array(
    z
      .string("Labels can't be empty")
      .trim()
      .min(1, "Labels can't be empty")
      .max(LABEL_NAME_MAX, `Labels must be ${LABEL_NAME_MAX} characters or fewer`),
    'Labels must be a list',
  )
  .max(LABELS_PER_ISSUE_MAX, `An issue can have at most ${LABELS_PER_ISSUE_MAX} labels`)
const titleSchema = z
  .string()
  .trim()
  .min(1, 'Title is required')
  .max(ISSUE_TITLE_MAX, `Title must be ${ISSUE_TITLE_MAX} characters or fewer`)
const descriptionSchema = z.string().max(DESCRIPTION_INPUT_MAX, 'Description is too long')
const descriptionFormatSchema = z.enum(DESCRIPTION_FORMATS, 'Unknown description format')
const prioritySchema = z.enum(ISSUE_PRIORITIES, 'Unknown priority')
const reporterSchema = z.string('Reporter is required').pipe(userIdSchema)

const createBody = z
  .object({
    title: titleSchema,
    description: descriptionSchema.optional(),
    descriptionFormat: descriptionFormatSchema.optional(),
    status: z.enum(ISSUE_STATUSES).default('todo'),
    typeId: z.uuid('Invalid issue type id').optional(),
    parentId: z.uuid('Invalid parent id').optional(),
    assigneeId: userIdSchema.nullable().optional(),
    reporterId: reporterSchema.optional(),
    priority: prioritySchema.default(DEFAULT_PRIORITY),
    startDate: dateSchema.nullable().optional(),
    dueDate: dateSchema.nullable().optional(),
    labels: labelsSchema.optional(),
    estimate: estimateSchema.nullable().optional(),
  })
  .superRefine((body, ctx) => {
    if (typeof body.startDate === 'string' && typeof body.dueDate === 'string' && body.dueDate < body.startDate) {
      ctx.addIssue({ code: 'custom', path: ['dueDate'], message: DATE_ORDER_MESSAGE })
    }
  })

const updateBody = z
  .object({
    title: titleSchema,
    description: descriptionSchema.nullable(),
    descriptionFormat: descriptionFormatSchema,
    status: z.enum(ISSUE_STATUSES),
    typeId: z.uuid('Invalid issue type id'),
    parentId: z.uuid('Invalid parent id').nullable(),
    assigneeId: userIdSchema.nullable(),
    reporterId: reporterSchema,
    priority: prioritySchema,
    startDate: dateSchema.nullable(),
    dueDate: dateSchema.nullable(),
    labels: labelsSchema,
    estimate: estimateSchema.nullable(),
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

type IssueRow = typeof issue.$inferSelect

function toIssue(row: IssueRow, rollup: IssueRollup | null, labels: string[]): Issue {
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    description: row.description,
    descriptionFormat: row.descriptionFormat,
    status: row.status,
    typeId: row.typeId,
    parentId: row.parentId,
    rank: row.rank,
    assigneeId: row.assigneeId,
    reporterId: row.reporterId,
    priority: row.priority,
    startDate: row.startDate,
    dueDate: row.dueDate,
    estimate: row.estimate,
    labels,
    rollup,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

/** One issue with its roll-up and labels, for single-issue responses. */
async function withExtras(row: IssueRow): Promise<Issue> {
  const [rollups, labels] = await Promise.all([getRollups(db, [row.id]), getLabelsByIssue(db, [row.id])])
  return toIssue(row, rollups.get(row.id) ?? null, labels.get(row.id) ?? [])
}

/** Several issues with their roll-ups and labels (one query each). `all` means every issue. */
async function listWithExtras(rows: IssueRow[], all = false): Promise<Issue[]> {
  const ids = all ? undefined : rows.map((row) => row.id)
  const [rollups, labels] = await Promise.all([getRollups(db, ids), getLabelsByIssue(db, ids)])
  return rows.map((row) => toIssue(row, rollups.get(row.id) ?? null, labels.get(row.id) ?? []))
}

export const issuesRoutes = new Hono<AuthEnv>()
  .use(requireAuth)

  // List all issues in rank order (oldest first for issues that have never been moved).
  .get('/', async (c) => {
    const rows = await db.select().from(issue).orderBy(rankOrder, asc(issue.number))
    return c.json({ issues: await listWithExtras(rows, true) })
  })

  // Create an issue. Without typeId it gets the default type (or the first type below the parent).
  .post('/', async (c) => {
    const parsed = createBody.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return validationErrorResponse(c, parsed.error)

    const { title, status, typeId, parentId, assigneeId, reporterId, priority, startDate, dueDate, labels, estimate } =
      parsed.data
    try {
      const normalized = normalizeDescription(parsed.data.description, parsed.data.descriptionFormat)
      const created = await withHierarchyLock(async (tx) => {
        const resolved = await resolveCreateType(tx, { typeId, parentId })
        if (typeof assigneeId === 'string') await assertUserExists(tx, assigneeId, 'assigneeId')
        if (reporterId !== undefined) await assertUserExists(tx, reporterId, 'reporterId')
        const rank = await rankForNewIssue(tx)
        const [row] = await tx
          .insert(issue)
          .values({
            title,
            description: normalized?.description ?? null,
            descriptionFormat: normalized?.descriptionFormat ?? 'text',
            status,
            typeId: resolved.typeId,
            parentId: resolved.parentId,
            assigneeId: assigneeId ?? null,
            reporterId: reporterId ?? c.get('user').id,
            priority,
            startDate: startDate ?? null,
            dueDate: dueDate ?? null,
            estimate: estimate ?? null,
            rank,
            createdBy: c.get('user').id,
          })
          .returning()
        if (labels && labels.length > 0) await setIssueLabels(tx, row.id, labels)
        return row
      })
      return c.json({ issue: await withExtras(created) }, 201)
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // Update any field (the board uses this when a card is dragged). Everything runs in one transaction.
  .patch('/:id', async (c) => {
    const id = c.req.param('id')
    if (!z.uuid().safeParse(id).success) return c.json({ error: 'Not found' }, 404)

    const parsed = updateBody.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return validationErrorResponse(c, parsed.error)
    const { labels, description, descriptionFormat, ...columns } = parsed.data

    try {
      const normalized = normalizeDescription(description, descriptionFormat)
      const run = async (tx: Tx) => {
        if (columns.typeId !== undefined || columns.parentId !== undefined) {
          await checkIssueUpdate(tx, id, { typeId: columns.typeId, parentId: columns.parentId })
        }
        const [current] = await tx.select().from(issue).where(eq(issue.id, id)).for('update')
        if (!current) throw new HierarchyRuleError('Not found', { status: 404 })
        if (typeof columns.assigneeId === 'string') await assertUserExists(tx, columns.assigneeId, 'assigneeId')
        if (columns.reporterId !== undefined) await assertUserExists(tx, columns.reporterId, 'reporterId')
        if (columns.startDate !== undefined || columns.dueDate !== undefined) {
          assertDateOrder(
            columns.startDate !== undefined ? columns.startDate : current.startDate,
            columns.dueDate !== undefined ? columns.dueDate : current.dueDate,
            columns.dueDate !== undefined ? 'dueDate' : 'startDate',
          )
        }
        // updatedAt is set explicitly so a labels-only change still counts as an edit.
        const [updated] = await tx
          .update(issue)
          .set({ ...columns, ...normalized, updatedAt: new Date() })
          .where(eq(issue.id, id))
          .returning()
        if (labels !== undefined) await setIssueLabels(tx, id, labels)
        return updated
      }
      const treeChange = columns.typeId !== undefined || columns.parentId !== undefined
      const row = treeChange ? await withHierarchyLock(run) : await db.transaction(run)
      return c.json({ issue: await withExtras(row) })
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
      return c.json({ issue: await withExtras(row) })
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
    return c.json({ issues: await listWithExtras(rows) })
  })

  // The parent chain, root first, excluding the issue itself.
  .get('/:id/ancestors', async (c) => {
    const id = c.req.param('id')
    if (!z.uuid().safeParse(id).success) return c.json({ error: 'Not found' }, 404)
    const [found] = await db.select({ id: issue.id }).from(issue).where(eq(issue.id, id))
    if (!found) return c.json({ error: 'Not found' }, 404)

    const rows = await getAncestors(db, id)
    return c.json({ issues: await listWithExtras(rows) })
  })
