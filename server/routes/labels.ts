import { Hono } from 'hono'
import { db } from '../db/index.ts'
import { listLabelNames } from '../issues/fields.ts'
import { requireAuth, type AuthEnv } from '../middleware/requireAuth.ts'

export const labelsRoutes = new Hono<AuthEnv>()
  .use(requireAuth)

  // Every label that has ever been used, for suggestions.
  .get('/', async (c) => c.json({ labels: await listLabelNames(db) }))
