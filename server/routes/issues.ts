import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import {
  BULK_ISSUES_MAX,
  DEFAULT_PRIORITY,
  ESTIMATE_MAX,
  ISSUE_PRIORITIES,
  ISSUE_TITLE_MAX,
  LABELS_PER_ISSUE_MAX,
  LABEL_NAME_MAX,
  SUBTREE_DEPTH_MAX,
  issueKey,
  parseIssueKey,
  type Issue,
  type IssuePlacement,
  type IssueRollup,
} from '../../shared/issue.ts'
import type { StatusCategory } from '../../shared/workflow.ts'
import { DESCRIPTION_FORMATS, DESCRIPTION_INPUT_MAX } from '../../shared/richText.ts'
import { db } from '../db/index.ts'
import { issue, issueProject, project, workflowStatus } from '../db/schema.ts'
import { nameList } from '../hierarchy/schemes.ts'
import { getAncestors, getRollups, getSubtree, listedIssueIds, rankOrder, type IssueScope } from '../hierarchy/queries.ts'
import {
  applyMove,
  checkIssueUpdate,
  HierarchyRuleError,
  planMove,
  planPromotion,
  rankForNewIssue,
  resolveCreateType,
  ruleErrorResponse,
  validationErrorResponse,
  withHierarchyLock,
  type Placement,
  type Tx,
} from '../hierarchy/rules.ts'
import { lockForReparent, rebaseDescendants, samePosition } from '../hierarchy/tree.ts'
import { normalizeDescription } from '../issues/description.ts'
import {
  DATE_ORDER_MESSAGE,
  assertDateOrder,
  IssueFieldError,
  addLabelsToIssues,
  assertUserExists,
  getLabelsByIssue,
  issuesOverLabelLimit,
  normalizeLabels,
  removeLabelsFromIssues,
  setIssueLabels,
} from '../issues/fields.ts'
import { requireAuth, type AuthEnv } from '../middleware/requireAuth.ts'
import { addToProject, removeFromProject, setSection } from '../projects/placements.ts'
import { findIssueByKey, getExtraProjects, getProjectKeys } from '../projects/queries.ts'
import { allocateNumbers, assertIssuesWritable, assertProjectActive, moveSubtreeToProject } from '../projects/rules.ts'
import { firstSectionId } from '../projects/sections.ts'
import { assertTransitionsAllowed } from '../workflows/transitions.ts'
import { completedAtFor, getStatusCategories, resolveStatus } from '../workflows/workflows.ts'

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

const CHOOSE_PROJECT = 'Choose a project'
const projectIdSchema = z.string(CHOOSE_PROJECT).min(1, CHOOSE_PROJECT).pipe(z.uuid('Invalid project id'))

const listQuery = z.object({ projectId: projectIdSchema })

const createBody = z
  .object({
    projectId: projectIdSchema,
    title: titleSchema,
    description: descriptionSchema.optional(),
    descriptionFormat: descriptionFormatSchema.optional(),
    statusId: z.uuid('Invalid status id').optional(),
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
    statusId: z.uuid('Invalid status id'),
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
    projectId: z.uuid('Invalid project id').optional(),
    typeId: z.uuid('Invalid issue type id').optional(),
  })
  .refine((body) => !(body.beforeId && body.afterId), 'Give beforeId or afterId, not both')
  .refine((body) => body.typeId === undefined || body.parentId !== undefined, {
    message: 'Give parentId when changing the type',
    path: ['typeId'],
  })
  .refine((body) => body.typeId === undefined || body.projectId === undefined, {
    message: 'Give typeId or projectId, not both',
    path: ['typeId'],
  })
  .refine(
    (body) => body.parentId !== undefined || body.beforeId !== undefined || body.afterId !== undefined,
    'Nothing to move',
  )

const promoteBody = z.object({ typeId: z.uuid('Invalid issue type id').optional() })

const SUBTREE_DEPTH_MESSAGE = `Depth must be a whole number from 1 to ${SUBTREE_DEPTH_MAX}`

const moveToProjectBody = z.object({
  projectId: projectIdSchema,
  detach: z.boolean('detach must be true or false').optional(),
  typeMap: z.record(z.uuid('Invalid type id'), z.uuid('Invalid type id'), 'typeMap must be an object of type ids').optional(),
  statusMap: z.record(z.uuid('Invalid status id'), z.uuid('Invalid status id'), 'statusMap must be an object of status ids').optional(),
})

const addToProjectBody = z.object({ projectId: projectIdSchema })

const CHOOSE_SECTION = 'Choose a section'
const setSectionBody = z.object({
  sectionId: z.string(CHOOSE_SECTION).min(1, CHOOSE_SECTION).pipe(z.uuid(CHOOSE_SECTION)),
})

const bulkBody = z
  .object({
    ids: z
      .array(z.uuid('Invalid issue id'), 'Select at least one issue')
      .min(1, 'Select at least one issue')
      .max(BULK_ISSUES_MAX, `You can change at most ${BULK_ISSUES_MAX} issues at once`),
    statusId: z.uuid('Invalid status id').optional(),
    assigneeId: userIdSchema.nullable().optional(),
    priority: prioritySchema.optional(),
    addLabels: labelsSchema.optional(),
    removeLabels: labelsSchema.optional(),
  })
  .refine(
    (body) =>
      body.statusId !== undefined ||
      body.assigneeId !== undefined ||
      body.priority !== undefined ||
      (body.addLabels?.length ?? 0) > 0 ||
      (body.removeLabels?.length ?? 0) > 0,
    'Nothing to update',
  )

type IssueRow = typeof issue.$inferSelect

function toIssue(
  row: IssueRow,
  projectKey: string,
  rollup: IssueRollup | null,
  labels: string[],
  extraProjects: IssuePlacement[],
  categories: Map<string, StatusCategory>,
): Issue {
  return {
    id: row.id,
    projectId: row.projectId,
    number: row.number,
    key: issueKey(projectKey, row.number),
    title: row.title,
    description: row.description,
    descriptionFormat: row.descriptionFormat,
    statusId: row.statusId,
    // A status deleted between two reads: fall back on the completed date.
    statusCategory: categories.get(row.statusId) ?? (row.completedAt ? 'done' : 'todo'),
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    typeId: row.typeId,
    parentId: row.parentId,
    rank: row.rank,
    sectionId: row.sectionId,
    extraProjects,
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
  const [rollups, labels, keys, extras, categories] = await Promise.all([
    getRollups(db, [row.id]),
    getLabelsByIssue(db, [row.id]),
    getProjectKeys(db, [row.projectId]),
    getExtraProjects(db, [row.id]),
    getStatusCategories(db, [row.statusId]),
  ])
  return toIssue(row, keys.get(row.projectId) ?? '', rollups.get(row.id) ?? null, labels.get(row.id) ?? [], extras.get(row.id) ?? [], categories)
}

/** Several issues with their roll-ups, labels and project keys (one query each). `scope` defaults to the rows' ids. */
async function listWithExtras(rows: IssueRow[], scope?: IssueScope): Promise<Issue[]> {
  const where = scope ?? rows.map((row) => row.id)
  const [rollups, labels, keys, extras, categories] = await Promise.all([
    getRollups(db, where),
    getLabelsByIssue(db, where),
    getProjectKeys(db, rows.map((row) => row.projectId)),
    getExtraProjects(db, where),
    getStatusCategories(db, rows.map((row) => row.statusId)),
  ])
  return rows.map((row) =>
    toIssue(row, keys.get(row.projectId) ?? '', rollups.get(row.id) ?? null, labels.get(row.id) ?? [], extras.get(row.id) ?? [], categories),
  )
}

export const issuesRoutes = new Hono<AuthEnv>()
  .use(requireAuth)

  // List one project's issues in rank order (oldest first for issues that have never been moved).
  // An archived project's issues are still listed.
  .get('/', async (c) => {
    const parsed = listQuery.safeParse({ projectId: c.req.query('projectId') })
    if (!parsed.success) return validationErrorResponse(c, parsed.error)
    const { projectId } = parsed.data
    const [found] = await db.select({ id: project.id }).from(project).where(eq(project.id, projectId))
    if (!found) return c.json({ error: 'Project not found', field: 'projectId' }, 404)

    // Home issues, plus the project's extra items and all their descendants, in this project's order.
    const placed = await db
      .select({ issue })
      .from(issue)
      .leftJoin(issueProject, and(eq(issueProject.issueId, issue.id), eq(issueProject.projectId, projectId)))
      .where(sql`${issue.id} in ${listedIssueIds(projectId)}`)
      .orderBy(sql`coalesce(${issueProject.rank}, ${issue.rank}) collate "C"`, asc(issue.number))
    return c.json({ issues: await listWithExtras(placed.map((row) => row.issue), { projectId }) })
  })

  // Find an issue by its display key (any letter case, current or former key).
  .get('/by-key/:key', async (c) => {
    if (!parseIssueKey(c.req.param('key'))) return c.json({ error: 'Not found' }, 404)
    const row = await findIssueByKey(db, c.req.param('key'))
    if (!row) return c.json({ error: 'Not found' }, 404)
    return c.json({ issue: await withExtras(row) })
  })

  // Create an issue. Without typeId it gets the default type (or the first type below the parent).
  .post('/', async (c) => {
    const parsed = createBody.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return validationErrorResponse(c, parsed.error)

    const { projectId, title, statusId, typeId, parentId, assigneeId, reporterId, priority, startDate, dueDate, labels, estimate } =
      parsed.data
    try {
      const normalized = normalizeDescription(parsed.data.description, parsed.data.descriptionFormat)
      const created = await withHierarchyLock(async (tx) => {
        await assertProjectActive(tx, projectId, 'projectId')
        const resolved = await resolveCreateType(tx, { projectId, typeId, parentId })
        const status = await resolveStatus(tx, projectId, statusId)
        if (typeof assigneeId === 'string') await assertUserExists(tx, assigneeId, 'assigneeId')
        if (reporterId !== undefined) await assertUserExists(tx, reporterId, 'reporterId')
        const rank = await rankForNewIssue(tx)
        const number = await allocateNumbers(tx, projectId, 1)
        const [row] = await tx
          .insert(issue)
          .values({
            projectId,
            number,
            title,
            description: normalized?.description ?? null,
            descriptionFormat: normalized?.descriptionFormat ?? 'text',
            statusId: status.id,
            completedAt: status.category === 'done' ? new Date() : null,
            typeId: resolved.typeId,
            parentId: resolved.parentId,
            path: resolved.path,
            depth: resolved.depth,
            sectionId: resolved.parentId ? null : await firstSectionId(tx, projectId),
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

  // Change several issues at once (status, assignee, priority, add/remove labels). All or nothing.
  // Registered before /:id routes so "bulk" is never read as an id.
  .post('/bulk', async (c) => {
    const parsed = bulkBody.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return validationErrorResponse(c, parsed.error)
    const { statusId, assigneeId, priority, addLabels = [], removeLabels = [] } = parsed.data
    const ids = [...new Set(parsed.data.ids)]

    const addKeys = new Set(normalizeLabels(addLabels).map((name) => name.toLowerCase()))
    if (normalizeLabels(removeLabels).some((name) => addKeys.has(name.toLowerCase()))) {
      return c.json({ error: "A label can't be added and removed at once", field: 'removeLabels' }, 400)
    }

    try {
      // A status change takes the hierarchy lock, so the status can't be deleted between the check and the write.
      const runBulk = async (tx: Tx) => {
        // Lock in id order so two overlapping bulk edits can't deadlock.
        const locked = await tx
          .select({ id: issue.id })
          .from(issue)
          .where(inArray(issue.id, ids))
          .orderBy(asc(issue.id))
          .for('update')
        if (locked.length < ids.length) {
          throw new IssueFieldError('Some of the selected issues no longer exist. Reload the list and try again.', 'ids')
        }
        await assertIssuesWritable(tx, ids)
        if (typeof assigneeId === 'string') await assertUserExists(tx, assigneeId, 'assigneeId')

        let statusSet = {}
        if (statusId !== undefined) {
          const [status] = await tx.select().from(workflowStatus).where(eq(workflowStatus.id, statusId))
          if (!status) throw new IssueFieldError('Status not found', 'statusId')
          const misfits = await tx
            .select({ projectKey: project.key, number: issue.number })
            .from(issue)
            .innerJoin(project, eq(project.id, issue.projectId))
            .where(and(inArray(issue.id, ids), ne(project.workflowId, status.workflowId)))
            .orderBy(project.key, issue.number)
          if (misfits.length > 0) {
            throw new IssueFieldError(
              `This status isn't in the workflow of ${nameList(misfits.map((row) => issueKey(row.projectKey, row.number)))}.`,
              'statusId',
            )
          }
          await assertTransitionsAllowed(tx, status, ids)
          statusSet = { statusId: status.id, completedAt: completedAtFor(status.category) }
        }

        // Runs for a labels-only change too, so updatedAt always moves.
        await tx
          .update(issue)
          .set({
            ...statusSet,
            ...(assigneeId !== undefined && { assigneeId }),
            ...(priority !== undefined && { priority }),
            updatedAt: new Date(),
          })
          .where(inArray(issue.id, ids))

        if (addLabels.length > 0) {
          await addLabelsToIssues(tx, ids, addLabels)
          const over = await issuesOverLabelLimit(tx, ids)
          if (over.length > 0) {
            const keys = over.slice(0, 5).map((row) => row.key)
            const more = over.length - keys.length
            throw new IssueFieldError(
              `${keys.join(', ')}${more > 0 ? `, and ${more} more` : ''} would have more than ${LABELS_PER_ISSUE_MAX} labels.`,
              'addLabels',
            )
          }
        }
        if (removeLabels.length > 0) await removeLabelsFromIssues(tx, ids, removeLabels)
      }
      if (statusId !== undefined) await withHierarchyLock(runBulk)
      else await db.transaction(runBulk)
      const rows = await db.select().from(issue).where(inArray(issue.id, ids)).orderBy(rankOrder, asc(issue.number))
      return c.json({ issues: await listWithExtras(rows) })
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
        await assertIssuesWritable(tx, [id])
        let placement: Placement | undefined
        if (columns.typeId !== undefined || columns.parentId !== undefined) {
          ;({ placement } = await checkIssueUpdate(tx, id, { typeId: columns.typeId, parentId: columns.parentId }))
        }
        // Lock the issue, its subtree and the new parent in id order before any other row lock on them.
        const moved = !!placement && !samePosition(placement.old, placement.position)
        if (moved) await lockForReparent(tx, id, columns.parentId ?? null)
        const [current] = await tx.select().from(issue).where(eq(issue.id, id)).for('update')
        if (!current) throw new HierarchyRuleError('Not found', { status: 404 })
        let statusSet = {}
        if (columns.statusId !== undefined) {
          const status = await resolveStatus(tx, current.projectId, columns.statusId)
          await assertTransitionsAllowed(tx, status, [id])
          statusSet = { statusId: status.id, completedAt: completedAtFor(status.category) }
        }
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
          .set({
            ...columns,
            ...statusSet,
            ...(placement && { sectionId: placement.sectionId, path: placement.position.path, depth: placement.position.depth }),
            ...normalized,
            updatedAt: new Date(),
          })
          .where(eq(issue.id, id))
          .returning()
        if (placement && moved) await rebaseDescendants(tx, id, placement.old, placement.position)
        if (labels !== undefined) await setIssueLabels(tx, id, labels)
        return updated
      }
      const treeChange = columns.typeId !== undefined || columns.parentId !== undefined
      const row = treeChange || columns.statusId !== undefined ? await withHierarchyLock(run) : await db.transaction(run)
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
        // Reordering an extra item in one of its other projects only needs that project to be active.
        const { projectId } = parsed.data
        const [extra] =
          projectId !== undefined && typeof parsed.data.parentId !== 'string'
            ? await tx
                .select({ issueId: issueProject.issueId })
                .from(issueProject)
                .where(and(eq(issueProject.issueId, id), eq(issueProject.projectId, projectId)))
            : []
        if (extra && projectId) await assertProjectActive(tx, projectId, 'projectId')
        else await assertIssuesWritable(tx, [id])
        const plan = await planMove(tx, id, parsed.data)
        if (plan.extraProjectId) {
          await tx
            .update(issueProject)
            .set({ rank: plan.rank })
            .where(and(eq(issueProject.issueId, id), eq(issueProject.projectId, plan.extraProjectId)))
          const [unchanged] = await tx.select().from(issue).where(eq(issue.id, id))
          return unchanged
        }
        return applyMove(tx, id, plan)
      })
      return c.json({ issue: await withExtras(row) })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // Promote an issue one level: under its grandparent (or at the top level), right after its old
  // parent. The grandparent is worked out under the lock. `typeId` changes the type in the same step.
  .post('/:id/promote', async (c) => {
    const id = c.req.param('id')
    if (!z.uuid().safeParse(id).success) return c.json({ error: 'Not found' }, 404)

    const parsed = promoteBody.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return validationErrorResponse(c, parsed.error)

    try {
      const row = await withHierarchyLock(async (tx) => {
        await assertIssuesWritable(tx, [id])
        const plan = await planPromotion(tx, id, parsed.data.typeId)
        return applyMove(tx, id, plan)
      })
      return c.json({ issue: await withExtras(row) })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // Move an issue and all its descendants to another project, in one transaction.
  .post('/:id/move-to-project', async (c) => {
    const id = c.req.param('id')
    if (!z.uuid().safeParse(id).success) return c.json({ error: 'Not found' }, 404)

    const parsed = moveToProjectBody.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return validationErrorResponse(c, parsed.error)

    try {
      const movedIds = await withHierarchyLock((tx) => moveSubtreeToProject(tx, id, parsed.data))
      const [row] = await db.select().from(issue).where(eq(issue.id, id))
      return c.json({ issue: await withExtras(row), movedIds })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // Add an issue without a parent to another project (last in that project's first section).
  .post('/:id/projects', async (c) => {
    const id = c.req.param('id')
    if (!z.uuid().safeParse(id).success) return c.json({ error: 'Not found' }, 404)
    const parsed = addToProjectBody.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return validationErrorResponse(c, parsed.error)

    try {
      const row = await withHierarchyLock(async (tx) => {
        await addToProject(tx, id, parsed.data.projectId)
        const [found] = await tx.select().from(issue).where(eq(issue.id, id))
        return found
      })
      return c.json({ issue: await withExtras(row) }, 201)
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // Change the issue's section in one project (its home project or another one it is in).
  .patch('/:id/projects/:projectId', async (c) => {
    const id = c.req.param('id')
    const projectId = c.req.param('projectId')
    if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(projectId).success) {
      return c.json({ error: 'Not found' }, 404)
    }
    const parsed = setSectionBody.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return validationErrorResponse(c, parsed.error)

    try {
      const row = await withHierarchyLock(async (tx) => {
        await setSection(tx, id, projectId, parsed.data.sectionId)
        const [found] = await tx.select().from(issue).where(eq(issue.id, id))
        return found
      })
      return c.json({ issue: await withExtras(row) })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // Remove the issue from one of its other projects. Removing it from a project it isn't in is fine.
  .delete('/:id/projects/:projectId', async (c) => {
    const id = c.req.param('id')
    const projectId = c.req.param('projectId')
    if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(projectId).success) {
      return c.json({ error: 'Not found' }, 404)
    }

    try {
      const row = await withHierarchyLock(async (tx) => {
        await removeFromProject(tx, id, projectId)
        const [found] = await tx.select().from(issue).where(eq(issue.id, id))
        return found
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

  // The issue and its descendants down to `depth` levels below it (all without `depth`), parents always
  // before their children. Every issue has its full roll-up, so a client can tell which have more to load.
  .get('/:id/subtree', async (c) => {
    const id = c.req.param('id')
    if (!z.uuid().safeParse(id).success) return c.json({ error: 'Not found' }, 404)
    const rawDepth = c.req.query('depth')
    let levels: number | undefined
    if (rawDepth !== undefined) {
      levels = /^\d{1,6}$/.test(rawDepth) ? Number(rawDepth) : NaN
      if (!(levels >= 1 && levels <= SUBTREE_DEPTH_MAX)) return c.json({ error: SUBTREE_DEPTH_MESSAGE, field: 'depth' }, 400)
    }
    const [root] = await db.select().from(issue).where(eq(issue.id, id))
    if (!root) return c.json({ error: 'Not found' }, 404)

    const rows = [root, ...(await getSubtree(db, root, levels))]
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
