// Central place for server environment variables. Values come from .env.local,
// loaded by the npm scripts via `--env-file=.env.local`.

function required(name: string): string {
  const value = process.env[name]
  if (!value) {
    throw new Error(
      `Missing environment variable ${name}. Copy .env.example to .env.local and fill it in.`,
    )
  }
  return value
}

export const env = {
  databaseUrl: required('DATABASE_URL'),
  authSecret: required('BETTER_AUTH_SECRET'),
  // URL the browser uses to reach the app (Vite dev server by default).
  clientOrigin: process.env.CLIENT_ORIGIN ?? 'http://localhost:5173',
  port: Number(process.env.SERVER_PORT ?? 3001),
}
