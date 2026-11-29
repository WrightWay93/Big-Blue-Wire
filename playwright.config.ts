import { defineConfig } from '@playwright/test'

// Run against a Preview or production URL: BASE_URL=<url> npm run e2e
// Without BASE_URL it targets the local dev server (npm run dev).
export default defineConfig({
  testDir: 'e2e',
  reporter: 'list',
  use: {
    baseURL: process.env.BASE_URL ?? 'http://localhost:3000',
    trace: 'off',
  },
})
