import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { db } from './db/index.ts'
import * as schema from './db/schema.ts'
import { env } from './env.ts'

export const auth = betterAuth({
  secret: env.authSecret,
  // The browser reaches the API through the Vite proxy, so the public URL is the client origin.
  baseURL: env.clientOrigin,
  trustedOrigins: [env.clientOrigin],
  database: drizzleAdapter(db, { provider: 'pg', schema }),
  emailAndPassword: {
    enabled: true,
    // Email verification and password reset are intentionally off for now.
    requireEmailVerification: false,
    minPasswordLength: 8,
  },
})
