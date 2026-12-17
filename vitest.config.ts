import { defineConfig } from 'vitest/config'

// Unit tests run in Node. Workers-runtime tests (@cloudflare/vitest-pool-workers) arrive in Step 4.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.{ts,tsx}'],
    environment: 'node',
  },
})
