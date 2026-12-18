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
} from '../../shared/project.ts'
import { db } from '../db/index.ts'
import { project, projectKeyAlias } from '../db/schema.ts'
import { HierarchyRuleError, ruleErrorResponse, validationErrorResponse, withHierarchyLock } from '../hierarchy/rules.ts'
import { requireAuth, type AuthEnv } from '../middleware/requireAuth.ts'
import { loadProject, loadProjects } from '../projects/queries.ts'
import { assertKeyAvailable } from '../projects/rules.ts'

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
})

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

const notFound = () => new HierarchyRuleError('Not found', { status: 404 })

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
        const [row] = await tx
          .insert(project)
          .values({
            name,
            key,
            description: description ?? null,
            icon: icon ?? DEFAULT_PROJECT_ICON,
            color: color ?? DEFAULT_PROJECT_COLOR,
            createdBy: c.get('user').id,
          })
          .returning({ id: project.id })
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
