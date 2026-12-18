import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { resolveTestEnv } from './server/test/test-database.ts'

// Every test worker gets DATABASE_URL for the *_test database, never the dev one.
const { env } = resolveTestEnv()

export default defineConfig({
  plugins: [react()],
  test: {
    env,
    projects: [
      {
        extends: true,
        test: {
          name: 'web',
          environment: 'jsdom',
          include: ['src/**/*.test.{ts,tsx}'],
          setupFiles: ['src/test/setup.ts'],
        },
      },
      {
        extends: true,
        test: { name: 'shared', environment: 'node', include: ['shared/**/*.test.ts'] },
      },
      {
        extends: true,
        test: {
          name: 'server',
          environment: 'node',
          include: ['server/**/*.test.ts'],
          globalSetup: ['server/test/global-setup.ts'],
          // One file at a time: the files share the test database.
          fileParallelism: false,
        },
      },
    ],
  },
})
