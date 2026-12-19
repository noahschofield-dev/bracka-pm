import { Hono } from 'hono'
import { z } from 'zod'
import { STATUS_CATEGORIES, WORKFLOW_NAME_MAX } from '../../shared/workflow.ts'
import { db } from '../db/index.ts'
import { HierarchyRuleError, ruleErrorResponse, validationErrorResponse, withHierarchyLock } from '../hierarchy/rules.ts'
import { requireAuth, type AuthEnv } from '../middleware/requireAuth.ts'
import { setTransitions } from '../workflows/transitions.ts'
import {
  createStatus,
  createWorkflow,
  deleteStatus,
  deleteWorkflow,
  loadWorkflow,
  loadWorkflows,
  renameWorkflow,
  requireWorkflow,
  updateStatus,
} from '../workflows/workflows.ts'

const name = z
  .string('Name is required')
  .trim()
  .min(1, 'Name is required')
  .max(WORKFLOW_NAME_MAX, `Name must be ${WORKFLOW_NAME_MAX} characters or fewer`)
const position = z.number('Position must be a whole number').int('Position must be a whole number').min(0, 'Position is out of range')
const category = z.enum(STATUS_CATEGORIES, { error: 'Unknown category' })
const color = z
  .string('Color must be a hex value like #4f46e5')
  .regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a hex value like #4f46e5')
  .transform((value) => value.toLowerCase())

const createWorkflowBody = z.object({ name, copyFromId: z.uuid('Invalid workflow id').optional() })
const renameWorkflowBody = z.object({ name })
const createStatusBody = z.object({ name, category, color, position: position.optional() })
const updateStatusBody = z
  .object({ name, category, color, position })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Nothing to update')

const transitionsBody = z.object({
  enforce: z.boolean('enforce must be true or false'),
  transitions: z
    .array(
      z
        .object({ fromId: z.uuid('Invalid status id'), toId: z.uuid('Invalid status id') })
        .refine((pair) => pair.fromId !== pair.toId, 'A transition needs two different statuses.'),
      'transitions must be a list',
    ),
})

const notFound = () => new HierarchyRuleError('Not found', { status: 404 })

/** A malformed id in the path is a 404, like an unknown one. */
function pathId(value: string): string {
  if (!z.uuid().safeParse(value).success) throw notFound()
  return value
}

export const workflowsRoutes = new Hono<AuthEnv>()
  .use(requireAuth)

  // Every workflow with its statuses: the default first, then by name.
  .get('/', async (c) => c.json({ workflows: await loadWorkflows(db) }))

  .get('/:id', async (c) => {
    try {
      const found = await loadWorkflow(db, pathId(c.req.param('id')))
      if (!found) throw notFound()
      return c.json({ workflow: found })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // Create a workflow: the starter statuses, or a copy of another workflow.
  .post('/', async (c) => {
    const parsed = createWorkflowBody.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return validationErrorResponse(c, parsed.error)
    try {
      const created = await withHierarchyLock(async (tx) => requireWorkflow(tx, await createWorkflow(tx, parsed.data)))
      return c.json({ workflow: created }, 201)
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  .patch('/:id', async (c) => {
    try {
      const id = pathId(c.req.param('id'))
      const parsed = renameWorkflowBody.safeParse(await c.req.json().catch(() => null))
      if (!parsed.success) return validationErrorResponse(c, parsed.error)
      const updated = await withHierarchyLock(async (tx) => {
        await renameWorkflow(tx, id, parsed.data.name)
        return requireWorkflow(tx, id)
      })
      return c.json({ workflow: updated })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  .delete('/:id', async (c) => {
    try {
      const id = pathId(c.req.param('id'))
      await withHierarchyLock((tx) => deleteWorkflow(tx, id))
      return c.json({ ok: true })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  .post('/:id/statuses', async (c) => {
    try {
      const id = pathId(c.req.param('id'))
      const parsed = createStatusBody.safeParse(await c.req.json().catch(() => null))
      if (!parsed.success) return validationErrorResponse(c, parsed.error)
      const updated = await withHierarchyLock(async (tx) => {
        await createStatus(tx, id, parsed.data)
        return requireWorkflow(tx, id)
      })
      return c.json({ workflow: updated }, 201)
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // Replaces the whole list of allowed moves and turns the rule on or off. The list is kept while it's off.
  .put('/:id/transitions', async (c) => {
    try {
      const id = pathId(c.req.param('id'))
      const parsed = transitionsBody.safeParse(await c.req.json().catch(() => null))
      if (!parsed.success) return validationErrorResponse(c, parsed.error)
      const updated = await withHierarchyLock(async (tx) => {
        await setTransitions(tx, await requireWorkflow(tx, id), parsed.data)
        return requireWorkflow(tx, id)
      })
      return c.json({ workflow: updated })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  .patch('/:id/statuses/:statusId', async (c) => {
    try {
      const id = pathId(c.req.param('id'))
      const statusId = pathId(c.req.param('statusId'))
      const parsed = updateStatusBody.safeParse(await c.req.json().catch(() => null))
      if (!parsed.success) return validationErrorResponse(c, parsed.error)
      const updated = await withHierarchyLock(async (tx) => {
        await updateStatus(tx, id, statusId, parsed.data)
        return requireWorkflow(tx, id)
      })
      return c.json({ workflow: updated })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // A status in use needs `?replaceWith=<status id>`: all its items move there.
  .delete('/:id/statuses/:statusId', async (c) => {
    try {
      const id = pathId(c.req.param('id'))
      const statusId = pathId(c.req.param('statusId'))
      const raw = c.req.query('replaceWith')
      // A malformed id can't be one of this workflow's statuses, so it's refused like any other bad choice.
      const replaceWith = raw === undefined ? undefined : z.uuid().safeParse(raw).success ? raw : statusId
      const updated = await withHierarchyLock(async (tx) => {
        await deleteStatus(tx, id, statusId, replaceWith)
        return requireWorkflow(tx, id)
      })
      return c.json({ workflow: updated })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })
