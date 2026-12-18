import { createMiddleware } from 'hono/factory'
import { auth } from '../auth.ts'

export type AuthUser = typeof auth.$Infer.Session.user

export type AuthEnv = { Variables: { user: AuthUser } }

/** Rejects the request with 401 unless the caller has a valid session. Sets `c.get('user')`. */
export const requireAuth = createMiddleware<AuthEnv>(async (c, next) => {
  const session = await auth.api.getSession({ headers: c.req.raw.headers })
  if (!session) return c.json({ error: 'Unauthorized' }, 401)
  c.set('user', session.user)
  await next()
})
