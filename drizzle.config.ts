import { defineConfig } from 'drizzle-kit'

// drizzle-kit does not load .env files itself, so load .env.local here
// (Node 22+). If the file is missing, fall back to variables already in the environment.
try {
  process.loadEnvFile('.env.local')
} catch {
  // no .env.local; rely on the real environment
}

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is not set. Copy .env.example to .env.local and fill it in.')
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './server/db/schema.ts',
  out: './server/db/migrations',
  dbCredentials: { url: process.env.DATABASE_URL },
})
