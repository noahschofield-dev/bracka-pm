import { createAuthClient } from 'better-auth/react'

// No baseURL: requests go to the current origin under /api/auth.
// In dev the Vite proxy forwards them to the API server.
export const authClient = createAuthClient()

export const { useSession, signIn, signUp, signOut } = authClient
