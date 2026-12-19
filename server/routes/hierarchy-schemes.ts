import { and, eq, inArray } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { HIERARCHY_MODES, HIERARCHY_NAME_MAX, ISSUE_TYPE_ICONS, MAX_DEPTH_LIMIT } from '../../shared/hierarchy.ts'
import { db } from '../db/index.ts'
import { hierarchyLevel, issueType } from '../db/schema.ts'
import {
  applyLevelOrder,
  applyTypeOrder,
  assertUniqueName,
  checkLevelDelete,
  checkLevelInsert,
  checkLevelMove,
  checkTypeDelete,
  checkTypeMove,
  HierarchyRuleError,
  loadHierarchy,
  moveItem,
  ruleErrorResponse,
  validationErrorResponse,
  withHierarchyLock,
} from '../hierarchy/rules.ts'
import { createScheme, deleteScheme, loadScheme, loadSchemes, requireScheme, updateScheme } from '../hierarchy/schemes.ts'
import { requireAuth, type AuthEnv } from '../middleware/requireAuth.ts'

const name = z
  .string()
  .trim()
  .min(1, 'Name is required')
  .max(HIERARCHY_NAME_MAX, `Name must be ${HIERARCHY_NAME_MAX} characters or fewer`)
const position = z.number('Position must be a whole number').int('Position must be a whole number').min(0, 'Position is out of range')
const icon = z.enum(ISSUE_TYPE_ICONS, { error: 'Unknown icon' })
const color = z
  .string('Color must be a hex value like #4f46e5')
  .regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a hex value like #4f46e5')
  .transform((value) => value.toLowerCase())

const mode = z.enum(HIERARCHY_MODES, { error: 'Unknown mode' })
const maxDepthMessage = `Max depth must be a whole number from 1 to ${MAX_DEPTH_LIMIT}`
const maxDepth = z
  .number(maxDepthMessage)
  .int(maxDepthMessage)
  .min(1, maxDepthMessage)
  .max(MAX_DEPTH_LIMIT, maxDepthMessage)
  .nullable()
const depthLabel = z
  .string('Depth labels can\'t be empty')
  .trim()
  .min(1, "Depth labels can't be empty")
  .max(HIERARCHY_NAME_MAX, `Depth labels must be ${HIERARCHY_NAME_MAX} characters or fewer`)
const depthLabels = z.array(depthLabel).max(MAX_DEPTH_LIMIT, `At most ${MAX_DEPTH_LIMIT} depth labels`)

const createSchemeBody = z
  .object({ name, copyFromId: z.uuid('Invalid scheme id').optional(), mode: mode.optional() })
  .refine((body) => !(body.copyFromId && body.mode), { message: 'A copy keeps the mode of its source.', path: ['mode'] })
const updateSchemeBody = z
  .object({ name, mode, maxDepth, depthLabels })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Nothing to update')
const createLevelBody = z.object({ name, position })
const updateLevelBody = z
  .object({ name, position })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Nothing to update')
const createTypeBody = z.object({
  levelId: z.uuid('Invalid level id'),
  name,
  icon,
  color,
  position: position.optional(),
})
const updateTypeBody = z
  .object({ name, icon, color, levelId: z.uuid('Invalid level id'), position, isDefault: z.boolean() })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Nothing to update')

const notFound = () => new HierarchyRuleError('Not found', { status: 404 })

/** A malformed id in the path is a 404, like an unknown one. */
function pathId(value: string): string {
  if (!z.uuid().safeParse(value).success) throw notFound()
  return value
}

export const hierarchySchemesRoutes = new Hono<AuthEnv>()
  .use(requireAuth)

  // Every scheme with its levels and types: the default first, then by name.
  .get('/', async (c) => c.json({ schemes: await loadSchemes(db) }))

  .get('/:id', async (c) => {
    try {
      const scheme = await loadScheme(db, pathId(c.req.param('id')))
      if (!scheme) throw notFound()
      return c.json({ scheme })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // Create a scheme: empty (one level, one type, in the given mode) or as a copy of another.
  .post('/', async (c) => {
    const parsed = createSchemeBody.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return validationErrorResponse(c, parsed.error)
    try {
      const scheme = await withHierarchyLock(async (tx) => {
        const id = await createScheme(tx, parsed.data)
        return loadScheme(tx, id)
      })
      return c.json({ scheme }, 201)
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  .patch('/:id', async (c) => {
    try {
      const id = pathId(c.req.param('id'))
      const parsed = updateSchemeBody.safeParse(await c.req.json().catch(() => null))
      if (!parsed.success) return validationErrorResponse(c, parsed.error)
      const scheme = await withHierarchyLock(async (tx) => {
        await updateScheme(tx, id, parsed.data)
        return loadScheme(tx, id)
      })
      return c.json({ scheme })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  .delete('/:id', async (c) => {
    try {
      const id = pathId(c.req.param('id'))
      await withHierarchyLock((tx) => deleteScheme(tx, id))
      return c.json({ ok: true })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // Add a level at a position (0 is the top, the number of levels is the bottom).
  .post('/:id/levels', async (c) => {
    try {
      const schemeId = pathId(c.req.param('id'))
      const parsed = createLevelBody.safeParse(await c.req.json().catch(() => null))
      if (!parsed.success) return validationErrorResponse(c, parsed.error)
      const hierarchy = await withHierarchyLock(async (tx) => {
        await requireScheme(tx, schemeId)
        const h = await loadHierarchy(tx, schemeId)
        assertUniqueName(h, 'level', parsed.data.name)
        await checkLevelInsert(tx, schemeId, h, parsed.data.position)
        const [row] = await tx
          .insert(hierarchyLevel)
          .values({ schemeId, name: parsed.data.name, position: h.levels.length })
          .returning()
        const ids = h.levels.map((level) => level.id)
        ids.splice(parsed.data.position, 0, row.id)
        await applyLevelOrder(tx, ids)
        return loadHierarchy(tx, schemeId)
      })
      return c.json({ hierarchy }, 201)
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // Rename or reorder a level.
  .patch('/:id/levels/:levelId', async (c) => {
    try {
      const schemeId = pathId(c.req.param('id'))
      const id = pathId(c.req.param('levelId'))
      const parsed = updateLevelBody.safeParse(await c.req.json().catch(() => null))
      if (!parsed.success) return validationErrorResponse(c, parsed.error)
      const hierarchy = await withHierarchyLock(async (tx) => {
        await requireScheme(tx, schemeId)
        const h = await loadHierarchy(tx, schemeId)
        const level = h.levels.find((l) => l.id === id)
        if (!level) throw notFound()
        if (parsed.data.name !== undefined) {
          assertUniqueName(h, 'level', parsed.data.name, id)
          await tx.update(hierarchyLevel).set({ name: parsed.data.name }).where(eq(hierarchyLevel.id, id))
        }
        if (parsed.data.position !== undefined && parsed.data.position !== level.position) {
          await checkLevelMove(tx, schemeId, h, level, parsed.data.position)
          const ids = moveItem(
            h.levels.map((l) => l.id),
            level.position,
            parsed.data.position,
          )
          await applyLevelOrder(tx, ids)
        }
        return loadHierarchy(tx, schemeId)
      })
      return c.json({ hierarchy })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  .delete('/:id/levels/:levelId', async (c) => {
    try {
      const schemeId = pathId(c.req.param('id'))
      const id = pathId(c.req.param('levelId'))
      const hierarchy = await withHierarchyLock(async (tx) => {
        await requireScheme(tx, schemeId)
        const h = await loadHierarchy(tx, schemeId)
        const level = h.levels.find((l) => l.id === id)
        if (!level) throw notFound()
        await checkLevelDelete(tx, h, level)
        await tx.delete(hierarchyLevel).where(eq(hierarchyLevel.id, id))
        await applyLevelOrder(
          tx,
          h.levels.filter((l) => l.id !== id).map((l) => l.id),
        )
        return loadHierarchy(tx, schemeId)
      })
      return c.json({ hierarchy })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // Add an issue type to a level.
  .post('/:id/types', async (c) => {
    try {
      const schemeId = pathId(c.req.param('id'))
      const parsed = createTypeBody.safeParse(await c.req.json().catch(() => null))
      if (!parsed.success) return validationErrorResponse(c, parsed.error)
      const { levelId, name: typeName, icon: typeIcon, color: typeColor } = parsed.data
      const hierarchy = await withHierarchyLock(async (tx) => {
        await requireScheme(tx, schemeId)
        const h = await loadHierarchy(tx, schemeId)
        const level = h.levels.find((l) => l.id === levelId)
        if (!level) throw new HierarchyRuleError('Level not found', { field: 'levelId' })
        assertUniqueName(h, 'type', typeName)
        const at = parsed.data.position ?? level.types.length
        if (at > level.types.length) throw new HierarchyRuleError('Position is out of range', { field: 'position' })
        const [row] = await tx
          .insert(issueType)
          .values({ levelId, name: typeName, icon: typeIcon, color: typeColor, position: level.types.length })
          .returning()
        const ids = level.types.map((t) => t.id)
        ids.splice(at, 0, row.id)
        await applyTypeOrder(tx, levelId, ids)
        return loadHierarchy(tx, schemeId)
      })
      return c.json({ hierarchy }, 201)
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // Edit a type: name, icon, color, level, position, or make it the default of its scheme.
  .patch('/:id/types/:typeId', async (c) => {
    try {
      const schemeId = pathId(c.req.param('id'))
      const id = pathId(c.req.param('typeId'))
      const parsed = updateTypeBody.safeParse(await c.req.json().catch(() => null))
      if (!parsed.success) return validationErrorResponse(c, parsed.error)
      const body = parsed.data
      const hierarchy = await withHierarchyLock(async (tx) => {
        await requireScheme(tx, schemeId)
        const h = await loadHierarchy(tx, schemeId)
        const type = h.levels.flatMap((l) => l.types).find((t) => t.id === id)
        if (!type) throw notFound()
        if (body.isDefault === false) {
          throw new HierarchyRuleError('To change the default type, make another type the default.', { field: 'isDefault' })
        }
        const sourceLevel = h.levels.find((l) => l.id === type.levelId)!
        const targetLevel = body.levelId ? h.levels.find((l) => l.id === body.levelId) : sourceLevel
        if (!targetLevel) throw new HierarchyRuleError('Level not found', { field: 'levelId' })
        if (body.name !== undefined) assertUniqueName(h, 'type', body.name, id)

        const moving = targetLevel.id !== sourceLevel.id
        const reorder = moving || body.position !== undefined
        let at = 0
        if (reorder) {
          const remaining = targetLevel.types.filter((t) => t.id !== id)
          at = body.position ?? (moving ? remaining.length : type.position)
          await checkTypeMove(tx, schemeId, h, type, targetLevel, at)
        }

        const changes: Partial<typeof issueType.$inferInsert> = {}
        if (body.name !== undefined) changes.name = body.name
        if (body.icon !== undefined) changes.icon = body.icon
        if (body.color !== undefined) changes.color = body.color
        if (Object.keys(changes).length > 0) await tx.update(issueType).set(changes).where(eq(issueType.id, id))
        if (body.isDefault) {
          // Only this scheme's types: other schemes keep their own default.
          await tx
            .update(issueType)
            .set({ isDefault: false })
            .where(
              and(
                eq(issueType.isDefault, true),
                inArray(
                  issueType.levelId,
                  h.levels.map((l) => l.id),
                ),
              ),
            )
          await tx.update(issueType).set({ isDefault: true }).where(eq(issueType.id, id))
        }
        if (reorder) {
          const ids = targetLevel.types.filter((t) => t.id !== id).map((t) => t.id)
          ids.splice(at, 0, id)
          await applyTypeOrder(tx, targetLevel.id, ids)
          if (moving) {
            await applyTypeOrder(
              tx,
              sourceLevel.id,
              sourceLevel.types.filter((t) => t.id !== id).map((t) => t.id),
            )
          }
        }
        return loadHierarchy(tx, schemeId)
      })
      return c.json({ hierarchy })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  .delete('/:id/types/:typeId', async (c) => {
    try {
      const schemeId = pathId(c.req.param('id'))
      const id = pathId(c.req.param('typeId'))
      const hierarchy = await withHierarchyLock(async (tx) => {
        await requireScheme(tx, schemeId)
        const h = await loadHierarchy(tx, schemeId)
        const level = h.levels.find((l) => l.types.some((t) => t.id === id))
        const type = level?.types.find((t) => t.id === id)
        if (!level || !type) throw notFound()
        await checkTypeDelete(tx, type)
        await tx.delete(issueType).where(eq(issueType.id, id))
        await applyTypeOrder(
          tx,
          level.id,
          level.types.filter((t) => t.id !== id).map((t) => t.id),
        )
        return loadHierarchy(tx, schemeId)
      })
      return c.json({ hierarchy })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })
