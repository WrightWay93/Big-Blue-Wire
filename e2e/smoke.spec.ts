import { expect, test } from '@playwright/test'

test('the placeholder front loads', async ({ page }) => {
  const response = await page.goto('/')
  expect(response?.status()).toBe(200)
  await expect(page).toHaveTitle('Big Blue Wire')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Big Blue Wire — rebuilding')
})
