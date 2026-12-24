import { defineConfig } from 'vitest/config'
import { cloudflareTest } from '@cloudflare/vitest-plugin'

// Two projects: unit tests in Node, and pipeline/API tests inside the Workers runtime with a real
// local D1 and the rate-limit binding (@cloudflare/vitest-plugin). Neither loads wrangler.jsonc, so
// tests never touch remote resources or local secrets.
export default defineConfig({
  test: {
    projects: [
      {
        resolve: { tsconfigPaths: true },
        test: { name: 'node', include: ['tests/**/*.test.{ts,tsx}'], exclude: ['tests/workers/**'], environment: 'node' },
      },
      {
        resolve: { tsconfigPaths: true },
        plugins: [
          cloudflareTest({
            remoteBindings: false,
            miniflare: {
              compatibilityDate: '2026-11-29',
              compatibilityFlags: ['nodejs_compat'],
              d1Databases: ['DB'],
              ratelimits: {
                SEARCH_LIMIT: { namespace_id: '1001', simple: { limit: 60, period: 60 } },
                SEARCH_ALL: { namespace_id: '1011', simple: { limit: 600, period: 60 } },
                ZIP_LIMIT: { namespace_id: '1002', simple: { limit: 30, period: 60 } },
                ZIP_ALL: { namespace_id: '1012', simple: { limit: 300, period: 60 } },
                ADMIN_LIMIT: { namespace_id: '1003', simple: { limit: 5, period: 60 } },
              },
              bindings: { ENVIRONMENT: 'production', REFRESH_TOKEN: 'synthetic-test-token-not-a-secret' },
            },
          }),
        ],
        test: { name: 'workers', include: ['tests/workers/**/*.test.ts'] },
      },
    ],
  },
})
