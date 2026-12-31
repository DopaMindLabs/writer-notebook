import { test, expect } from '@playwright/test'

test.use({ viewport: { width: 1194, height: 834 }, deviceScaleFactor: 2, isMobile: true })

// Vercel can serve a directory's index.html without redirecting the browser
// to the trailing slash. Only replace the document, so the browser still
// resolves and loads scripts, stylesheets and data from the actual build.
for (const path of ['/benchmark/konva-ink', '/benchmark/handwriting', '/benchmark']) {
  test(`loads ${path} without a trailing slash`, async ({ page }) => {
    await page.route(
      (url) => url.pathname === path,
      (route) => route.fulfill({ path: 'dist' + path + '/index.html' }),
    )
    await page.goto(path + '?from=link' + (path.endsWith('handwriting') ? '#pencil' : ''))
    expect(new URL(page.url()).pathname).toBe(path)

    if (path === '/benchmark') {
      await expect(page.locator('#start')).toBeEnabled()
      const link = page.getByRole('link', { name: 'Try Konva' })
      expect(await link.evaluate((a: HTMLAnchorElement) => a.pathname)).toBe(
        '/benchmark/konva-ink/',
      )
      return
    }

    await expect(page.locator('#ink')).toHaveCSS('touch-action', 'none')
    await expect(page.locator('body')).toHaveAttribute('data-ready', 'true')
    if (path.endsWith('konva-ink')) {
      await expect(page.locator('.konvajs-content canvas')).toHaveCount(2)
      await page.getByRole('button', { name: 'Canvas 2D' }).tap()
      await expect(page.locator('#paper')).toBeVisible()
    } else {
      await expect(page.locator('#manual')).toHaveAttribute('aria-pressed', 'true')
    }
  })
}
