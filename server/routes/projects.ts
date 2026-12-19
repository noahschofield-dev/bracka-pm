import { and, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { ISSUE_TYPE_ICONS } from '../../shared/hierarchy.ts'
import {
  DEFAULT_PROJECT_COLOR,
  DEFAULT_PROJECT_ICON,
  PROJECT_DESCRIPTION_MAX,
  PROJECT_KEY_MESSAGE,
  PROJECT_KEY_PATTERN,
  PROJECT_NAME_MAX,
  DEFAULT_SECTION_NAME,
  SECTION_NAME_MAX,
} from '../../shared/project.ts'
import { db } from '../db/index.ts'
import { project, projectKeyAlias, projectSection } from '../db/schema.ts'
import {
  HierarchyRuleError,
  ruleErrorResponse,
  validationErrorResponse,
  withHierarchyLock,
  type Tx,
} from '../hierarchy/rules.ts'
import { requireAuth, type AuthEnv } from '../middleware/requireAuth.ts'
import { defaultSchemeId, loadScheme } from '../hierarchy/schemes.ts'
import { defaultWorkflowId, loadWorkflow } from '../workflows/workflows.ts'
import { projectStatusUsage, switchProjectWorkflow } from '../projects/workflow.ts'
import { loadProject, loadProjects } from '../projects/queries.ts'
import { archivedMessage, assertKeyAvailable } from '../projects/rules.ts'
import { projectTypeUsage, switchProjectScheme } from '../projects/scheme.ts'
import { createSection, deleteSection, updateSection } from '../projects/sections.ts'

const nameSchema = z
  .string('Name is required')
  .trim()
  .min(1, 'Name is required')
  .max(PROJECT_NAME_MAX, `Name must be ${PROJECT_NAME_MAX} characters or fewer`)
const keySchema = z.string(PROJECT_KEY_MESSAGE).trim().toUpperCase().regex(PROJECT_KEY_PATTERN, PROJECT_KEY_MESSAGE)
// A blank description is stored as null.
const descriptionSchema = z
  .string('Description must be text')
  .trim()
  .max(PROJECT_DESCRIPTION_MAX, `Description must be ${PROJECT_DESCRIPTION_MAX} characters or fewer`)
  .transform((value) => (value === '' ? null : value))
const iconSchema = z.enum(ISSUE_TYPE_ICONS, 'Unknown icon')
const colorSchema = z
  .string('Color must look like #4f46e5')
  .regex(/^#[0-9a-fA-F]{6}$/, 'Color must look like #4f46e5')
  .transform((value) => value.toLowerCase())

const createBody = z.object({
  name: nameSchema,
  key: keySchema,
  description: descriptionSchema.optional(),
  icon: iconSchema.optional(),
  color: colorSchema.optional(),
  schemeId: z.uuid('Invalid scheme id').optional(),
  workflowId: z.uuid('Invalid workflow id').optional(),
})

// Each type in use -> a type of the target scheme. Keys and values are type ids.
const typeMapSchema = z.record(z.uuid('Invalid type id'), z.uuid('Invalid type id'), 'typeMap must be an object of type ids')
const switchSchemeBody = z.object({ schemeId: z.uuid('Invalid scheme id'), typeMap: typeMapSchema.optional() })

// Each status in use -> a status of the target workflow. Keys and values are status ids.
const statusMapSchema = z.record(z.uuid('Invalid status id'), z.uuid('Invalid status id'), 'statusMap must be an object of status ids')
const switchWorkflowBody = z.object({ workflowId: z.uuid('Invalid workflow id'), statusMap: statusMapSchema.optional() })

const updateBody = z
  .object({
    name: nameSchema,
    key: keySchema,
    description: descriptionSchema.nullable(),
    icon: iconSchema,
    color: colorSchema,
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Nothing to update')

const sectionNameSchema = z
  .string('Name is required')
  .trim()
  .min(1, 'Name is required')
  .max(SECTION_NAME_MAX, `Name must be ${SECTION_NAME_MAX} characters or fewer`)
const POSITION_MESSAGE = 'Position must be a whole number from 0'
const createSectionBody = z.object({ name: sectionNameSchema })
const updateSectionBody = z
  .object({
    name: sectionNameSchema,
    position: z.number(POSITION_MESSAGE).int(POSITION_MESSAGE).min(0, POSITION_MESSAGE),
  })
  .partial()
  .refine((body) => body.name !== undefined || body.position !== undefined, 'Nothing to update')
const MOVE_TO_MESSAGE = 'Choose a section to move its work items to'
const moveToSchema = z.string(MOVE_TO_MESSAGE).pipe(z.uuid(MOVE_TO_MESSAGE))

const notFound = () => new HierarchyRuleError('Not found', { status: 404 })

/** The project must exist (404) and not be archived (400). */
async function assertProjectOpen(tx: Tx, id: string): Promise<void> {
  const [current] = await tx.select().from(project).where(eq(project.id, id))
  if (!current) throw notFound()
  if (current.archivedAt) throw new HierarchyRuleError(archivedMessage(current.name))
}

/** The id from the URL, or a 404 for anything that isn't a uuid. */
function parseId(id: string): string {
  if (!z.uuid().safeParse(id).success) throw notFound()
  return id
}

export const projectsRoutes = new Hono<AuthEnv>()
  .use(requireAuth)

  // Every project, archived ones included.
  .get('/', async (c) => c.json({ projects: await loadProjects(db) }))

  .post('/', async (c) => {
    const parsed = createBody.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return validationErrorResponse(c, parsed.error)
    const { name, key, description, icon, color } = parsed.data

    try {
      const id = await withHierarchyLock(async (tx) => {
        await assertKeyAvailable(tx, key)
        let schemeId = parsed.data.schemeId
        if (schemeId) {
          if (!(await loadScheme(tx, schemeId))) throw new HierarchyRuleError('Scheme not found', { field: 'schemeId' })
        } else {
          schemeId = (await defaultSchemeId(tx)) ?? undefined
          if (!schemeId) throw new Error('There is no default hierarchy scheme')
        }
        let workflowId = parsed.data.workflowId
        if (workflowId) {
          if (!(await loadWorkflow(tx, workflowId))) throw new HierarchyRuleError('Workflow not found', { field: 'workflowId' })
        } else {
          workflowId = (await defaultWorkflowId(tx)) ?? undefined
          if (!workflowId) throw new Error('There is no default workflow')
        }
        const [row] = await tx
          .insert(project)
          .values({
            name,
            key,
            description: description ?? null,
            schemeId,
            workflowId,
            icon: icon ?? DEFAULT_PROJECT_ICON,
            color: color ?? DEFAULT_PROJECT_COLOR,
            createdBy: c.get('user').id,
          })
          .returning({ id: project.id })
        await tx.insert(projectSection).values({ projectId: row.id, name: DEFAULT_SECTION_NAME, position: 0 })
        return row.id
      })
      return c.json({ project: await loadProject(db, id) }, 201)
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // Edit a project. Changing the key keeps the old one working as an alias.
  .patch('/:id', async (c) => {
    try {
      const id = parseId(c.req.param('id'))
      const parsed = updateBody.safeParse(await c.req.json().catch(() => null))
      if (!parsed.success) return validationErrorResponse(c, parsed.error)
      const changes = parsed.data

      await withHierarchyLock(async (tx) => {
        const [current] = await tx.select().from(project).where(eq(project.id, id))
        if (!current) throw notFound()
        if (current.archivedAt) {
          throw new HierarchyRuleError(`${current.name} is archived, so it can't be changed. Restore it first.`)
        }
        if (changes.key !== undefined && changes.key !== current.key) {
          await assertKeyAvailable(tx, changes.key, id)
          // Taking back one of its own retired keys.
          await tx
            .delete(projectKeyAlias)
            .where(and(eq(projectKeyAlias.key, changes.key), eq(projectKeyAlias.projectId, id)))
          await tx.insert(projectKeyAlias).values({ key: current.key, projectId: id })
        }
        await tx
          .update(project)
          .set({ ...changes, updatedAt: new Date() })
          .where(eq(project.id, id))
      })
      return c.json({ project: await loadProject(db, id) })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // The types the project's own issues use, with counts. Works for archived projects too.
  .get('/:id/type-usage', async (c) => {
    try {
      const id = parseId(c.req.param('id'))
      const [found] = await db.select({ id: project.id }).from(project).where(eq(project.id, id))
      if (!found) throw notFound()
      return c.json({ types: await projectTypeUsage(db, id) })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // Use another hierarchy scheme. Every type the project's issues use must be mapped to a type of
  // the new scheme, unless the project has no issues.
  .post('/:id/scheme', async (c) => {
    try {
      const id = parseId(c.req.param('id'))
      const parsed = switchSchemeBody.safeParse(await c.req.json().catch(() => null))
      if (!parsed.success) return validationErrorResponse(c, parsed.error)
      await withHierarchyLock((tx) => switchProjectScheme(tx, id, parsed.data))
      return c.json({ project: await loadProject(db, id) })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // The statuses the project's own issues use, with counts. Works for archived projects too.
  .get('/:id/status-usage', async (c) => {
    try {
      const id = parseId(c.req.param('id'))
      const [found] = await db.select({ id: project.id }).from(project).where(eq(project.id, id))
      if (!found) throw notFound()
      return c.json({ statuses: await projectStatusUsage(db, id) })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // Use another workflow. Every status the project's issues use must be mapped to a status of the
  // new workflow, unless the project has no issues.
  .post('/:id/workflow', async (c) => {
    try {
      const id = parseId(c.req.param('id'))
      const parsed = switchWorkflowBody.safeParse(await c.req.json().catch(() => null))
      if (!parsed.success) return validationErrorResponse(c, parsed.error)
      await withHierarchyLock((tx) => switchProjectWorkflow(tx, id, parsed.data))
      return c.json({ project: await loadProject(db, id) })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // Archiving twice is fine: the date of the first archive is kept.
  .post('/:id/archive', async (c) => {
    try {
      const id = parseId(c.req.param('id'))
      await withHierarchyLock(async (tx) => {
        const [current] = await tx.select().from(project).where(eq(project.id, id))
        if (!current) throw notFound()
        if (current.archivedAt) return
        await tx.update(project).set({ archivedAt: new Date(), updatedAt: new Date() }).where(eq(project.id, id))
      })
      return c.json({ project: await loadProject(db, id) })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  .post('/:id/restore', async (c) => {
    try {
      const id = parseId(c.req.param('id'))
      await withHierarchyLock(async (tx) => {
        const [current] = await tx.select().from(project).where(eq(project.id, id))
        if (!current) throw notFound()
        if (!current.archivedAt) return
        await tx.update(project).set({ archivedAt: null, updatedAt: new Date() }).where(eq(project.id, id))
      })
      return c.json({ project: await loadProject(db, id) })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // Sections. Every write returns the whole project, so the client swaps in the new section list.
  .post('/:id/sections', async (c) => {
    try {
      const id = parseId(c.req.param('id'))
      const parsed = createSectionBody.safeParse(await c.req.json().catch(() => null))
      if (!parsed.success) return validationErrorResponse(c, parsed.error)

      await withHierarchyLock(async (tx) => {
        await assertProjectOpen(tx, id)
        await createSection(tx, id, parsed.data.name)
      })
      return c.json({ project: await loadProject(db, id) }, 201)
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  .patch('/:id/sections/:sectionId', async (c) => {
    try {
      const id = parseId(c.req.param('id'))
      const sectionId = parseId(c.req.param('sectionId'))
      const parsed = updateSectionBody.safeParse(await c.req.json().catch(() => null))
      if (!parsed.success) return validationErrorResponse(c, parsed.error)

      await withHierarchyLock(async (tx) => {
        await assertProjectOpen(tx, id)
        await updateSection(tx, id, sectionId, parsed.data)
      })
      return c.json({ project: await loadProject(db, id) })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // Deleting a section moves its work items to `moveTo`, a section of the same project.
  .delete('/:id/sections/:sectionId', async (c) => {
    try {
      const id = parseId(c.req.param('id'))
      const sectionId = parseId(c.req.param('sectionId'))

      await withHierarchyLock(async (tx) => {
        await assertProjectOpen(tx, id)
        const [found] = await tx
          .select({ id: projectSection.id })
          .from(projectSection)
          .where(and(eq(projectSection.id, sectionId), eq(projectSection.projectId, id)))
        if (!found) throw notFound()
        const moveTo = moveToSchema.safeParse(c.req.query('moveTo'))
        if (!moveTo.success) throw new HierarchyRuleError(MOVE_TO_MESSAGE, { field: 'moveTo' })
        await deleteSection(tx, id, sectionId, moveTo.data)
      })
      return c.json({ project: await loadProject(db, id) })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })
