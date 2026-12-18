import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { HIERARCHY_NAME_MAX, ISSUE_TYPE_ICONS } from '../../shared/hierarchy.ts'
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

export const hierarchyRoutes = new Hono<AuthEnv>()
  .use(requireAuth)

  // The whole hierarchy: levels top first, each with its types.
  .get('/', async (c) => c.json({ hierarchy: await loadHierarchy(db) }))

  // Add a level at a position (0 is the top, the number of levels is the bottom).
  .post('/levels', async (c) => {
    const parsed = createLevelBody.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return validationErrorResponse(c, parsed.error)
    try {
      const hierarchy = await withHierarchyLock(async (tx) => {
        const h = await loadHierarchy(tx)
        assertUniqueName(h, 'level', parsed.data.name)
        await checkLevelInsert(tx, h, parsed.data.position)
        const [row] = await tx
          .insert(hierarchyLevel)
          .values({ name: parsed.data.name, position: h.levels.length })
          .returning()
        const ids = h.levels.map((level) => level.id)
        ids.splice(parsed.data.position, 0, row.id)
        await applyLevelOrder(tx, ids)
        return loadHierarchy(tx)
      })
      return c.json({ hierarchy }, 201)
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // Rename or reorder a level.
  .patch('/levels/:id', async (c) => {
    const id = c.req.param('id')
    if (!z.uuid().safeParse(id).success) return c.json({ error: 'Not found' }, 404)
    const parsed = updateLevelBody.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return validationErrorResponse(c, parsed.error)
    try {
      const hierarchy = await withHierarchyLock(async (tx) => {
        const h = await loadHierarchy(tx)
        const level = h.levels.find((l) => l.id === id)
        if (!level) throw notFound()
        if (parsed.data.name !== undefined) {
          assertUniqueName(h, 'level', parsed.data.name, id)
          await tx.update(hierarchyLevel).set({ name: parsed.data.name }).where(eq(hierarchyLevel.id, id))
        }
        if (parsed.data.position !== undefined && parsed.data.position !== level.position) {
          await checkLevelMove(tx, h, level, parsed.data.position)
          const ids = moveItem(
            h.levels.map((l) => l.id),
            level.position,
            parsed.data.position,
          )
          await applyLevelOrder(tx, ids)
        }
        return loadHierarchy(tx)
      })
      return c.json({ hierarchy })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  .delete('/levels/:id', async (c) => {
    const id = c.req.param('id')
    if (!z.uuid().safeParse(id).success) return c.json({ error: 'Not found' }, 404)
    try {
      const hierarchy = await withHierarchyLock(async (tx) => {
        const h = await loadHierarchy(tx)
        const level = h.levels.find((l) => l.id === id)
        if (!level) throw notFound()
        await checkLevelDelete(tx, h, level)
        await tx.delete(hierarchyLevel).where(eq(hierarchyLevel.id, id))
        await applyLevelOrder(
          tx,
          h.levels.filter((l) => l.id !== id).map((l) => l.id),
        )
        return loadHierarchy(tx)
      })
      return c.json({ hierarchy })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // Add an issue type to a level.
  .post('/types', async (c) => {
    const parsed = createTypeBody.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return validationErrorResponse(c, parsed.error)
    const { levelId, name: typeName, icon: typeIcon, color: typeColor } = parsed.data
    try {
      const hierarchy = await withHierarchyLock(async (tx) => {
        const h = await loadHierarchy(tx)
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
        return loadHierarchy(tx)
      })
      return c.json({ hierarchy }, 201)
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  // Edit a type: name, icon, color, level, position, or make it the default.
  .patch('/types/:id', async (c) => {
    const id = c.req.param('id')
    if (!z.uuid().safeParse(id).success) return c.json({ error: 'Not found' }, 404)
    const parsed = updateTypeBody.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return validationErrorResponse(c, parsed.error)
    const body = parsed.data
    try {
      const hierarchy = await withHierarchyLock(async (tx) => {
        const h = await loadHierarchy(tx)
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
          await checkTypeMove(tx, h, type, targetLevel, at)
        }

        const changes: Partial<typeof issueType.$inferInsert> = {}
        if (body.name !== undefined) changes.name = body.name
        if (body.icon !== undefined) changes.icon = body.icon
        if (body.color !== undefined) changes.color = body.color
        if (Object.keys(changes).length > 0) await tx.update(issueType).set(changes).where(eq(issueType.id, id))
        if (body.isDefault) {
          await tx.update(issueType).set({ isDefault: false }).where(eq(issueType.isDefault, true))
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
        return loadHierarchy(tx)
      })
      return c.json({ hierarchy })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

  .delete('/types/:id', async (c) => {
    const id = c.req.param('id')
    if (!z.uuid().safeParse(id).success) return c.json({ error: 'Not found' }, 404)
    try {
      const hierarchy = await withHierarchyLock(async (tx) => {
        const h = await loadHierarchy(tx)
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
        return loadHierarchy(tx)
      })
      return c.json({ hierarchy })
    } catch (err) {
      return ruleErrorResponse(c, err)
    }
  })

