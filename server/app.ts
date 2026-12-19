import { Hono } from 'hono'
import { auth } from './auth.ts'
import { hierarchySchemesRoutes } from './routes/hierarchy-schemes.ts'
import { issuesRoutes } from './routes/issues.ts'
import { labelsRoutes } from './routes/labels.ts'
import { projectsRoutes } from './routes/projects.ts'
import { usersRoutes } from './routes/users.ts'
import { workflowsRoutes } from './routes/workflows.ts'

/**
 * The API as a Hono app, without starting a server. `server/index.ts` serves it;
 * tests call it directly with `app.request(...)` (see server/test/helpers.ts).
 */
export const app = new Hono()

// All Better Auth endpoints live under /api/auth/* (sign-up, sign-in, sign-out, get-session, ...).
app.on(['GET', 'POST'], '/api/auth/*', (c) => auth.handler(c.req.raw))

app.route('/api/hierarchy-schemes', hierarchySchemesRoutes)
app.route('/api/workflows', workflowsRoutes)
app.route('/api/issues', issuesRoutes)
app.route('/api/projects', projectsRoutes)
app.route('/api/users', usersRoutes)
app.route('/api/labels', labelsRoutes)

app.get('/api/health', (c) => c.json({ ok: true }))

// Example of a protected route. Use the same pattern for future API routes.
app.get('/api/me', async (c) => {
  const session = await auth.api.getSession({ headers: c.req.raw.headers })
  if (!session) return c.json({ error: 'Unauthorized' }, 401)
  return c.json({ user: session.user })
})
