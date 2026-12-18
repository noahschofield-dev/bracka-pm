import { asc, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import type { UserSummary } from '../../shared/user.ts'
import { db } from '../db/index.ts'
import { user } from '../db/schema.ts'
import { requireAuth, type AuthEnv } from '../middleware/requireAuth.ts'

export const usersRoutes = new Hono<AuthEnv>()
  .use(requireAuth)

  // Everyone who can be an assignee or reporter. Only id, name and email are ever selected.
  .get('/', async (c) => {
    const users: UserSummary[] = await db
      .select({ id: user.id, name: user.name, email: user.email })
      .from(user)
      .orderBy(sql`lower(${user.name})`, asc(user.email))
    return c.json({ users })
  })
