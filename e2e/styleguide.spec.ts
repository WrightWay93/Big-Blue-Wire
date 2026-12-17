import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

// Step 2 Done when: /styleguide passes axe (contrast included), the reduced-motion ticker shows
// each item once, and screenshots at 390 and 1280 px go to docs/screenshots/step-2/ (SHOTS=1).

test('styleguide is noindex and has no serious or critical axe violations', async ({ page }) => {
  await page.goto('/styleguide')
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)
  const results = await new AxeBuilder({ page }).analyze()
  expect(results.passes.map((r) => r.id)).toContain('color-contrast')
  const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
})

test('a hostile title shows as text', async ({ page }) => {
  let dialog = false
  page.on('dialog', (d) => {
    dialog = true
    void d.dismiss()
  })
  await page.goto('/styleguide')
  await expect(page.getByText('<script>alert("x")</script>', { exact: false })).toBeVisible()
  expect(await page.locator('main script, main img').count()).toBe(0)
  expect(dialog).toBe(false)
})

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })
  test('the ticker shows each item once and does not move', async ({ page }) => {
    await page.goto('/styleguide')
    const track = page.locator('.ticker-track')
    await expect(track).toHaveCSS('animation-name', 'none')
    await expect(page.locator('.ticker [data-clone]')).toBeHidden()
    const visible = page.locator('.ticker li:visible')
    const texts = await visible.allInnerTexts()
    expect(texts.length).toBe(3)
    expect(new Set(texts).size).toBe(texts.length)
  })

  test('at 390px every ticker item fits on screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await page.goto('/styleguide')
    for (const li of await page.locator('.ticker li:visible').all()) {
      const box = await li.boundingBox()
      expect(box && box.x >= 0 && box.x + box.width <= 390).toBe(true)
    }
  })
})

test('the ticker loops with motion allowed', async ({ page }) => {
  await page.goto('/styleguide')
  await expect(page.locator('.ticker-track')).toHaveCSS('animation-name', 'ticker')
})

for (const width of [390, 1280]) {
  test(`screenshot at ${width}px`, async ({ page }) => {
    test.skip(!process.env.SHOTS, 'set SHOTS=1 to write screenshots')
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/styleguide')
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: `docs/screenshots/step-2/styleguide-${width}.png`, fullPage: true })
  })
}
