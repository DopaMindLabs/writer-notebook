import { test, expect, type Page } from '@playwright/test'

test.use({ viewport: { width: 1024, height: 768 }, deviceScaleFactor: 2, isMobile: true })
const trial = '/benchmark/konva-ink/'

async function pen(page: Page, type: string, x: number, y: number) {
  await page.locator('#ink').dispatchEvent('pointer' + type, {
    pointerId: 7,
    pointerType: 'pen',
    clientX: x,
    clientY: y,
    pressure: type === 'up' ? 0 : 0.6,
    buttons: type === 'up' ? 0 : 1,
  })
}

async function inkAt(page: Page, x: number, y: number, live = false) {
  return page.evaluate(
    ({ x, y, live }) => {
      const layers = document.querySelectorAll<HTMLCanvasElement>('#surface canvas')
      const canvas = live ? layers[layers.length - 1] : layers[0]
      const scale = canvas.width / innerWidth
      const pixels = canvas
        .getContext('2d')!
        .getImageData(Math.round(x * scale) - 3, Math.round(y * scale) - 3, 6, 6).data
      for (let i = 0; i < pixels.length; i += 4)
        if (pixels[i] < 160 && pixels[i + 3] > 100) return true
      return false
    },
    { x, y, live },
  )
}

test('Konva draws the live pen and tap dots, with shared undo and erasing across views', async ({
  page,
}) => {
  await page.goto(trial)
  await page.waitForSelector('body[data-ready]')
  await expect(page.locator('[data-engine=konva]')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.konvajs-content canvas')).toHaveCount(2)
  await pen(page, 'down', 220, 250)
  await pen(page, 'move', 320, 250)
  expect(await inkAt(page, 280, 250, true)).toBe(true)
  await pen(page, 'up', 360, 250)
  expect(await inkAt(page, 280, 250, true)).toBe(false)
  expect(await inkAt(page, 280, 250)).toBe(true)
  await pen(page, 'down', 260, 320)
  await pen(page, 'up', 260, 320)
  expect(await inkAt(page, 260, 320)).toBe(true)

  await page.locator('[data-engine=canvas]').tap()
  await expect(page.locator('.konvajs-content')).toHaveCount(0)
  expect(await inkAt(page, 260, 320)).toBe(true)
  await page.locator('#undo').tap()
  await expect.poll(() => inkAt(page, 260, 320)).toBe(false)
  await page.locator('#redo').tap()
  await expect.poll(() => inkAt(page, 260, 320)).toBe(true)
  await page.locator('#erase').tap()
  await pen(page, 'down', 310, 250)
  await pen(page, 'up', 310, 250)
  await page.locator('[data-engine=konva]').tap()
  expect(await inkAt(page, 280, 250)).toBe(false)
  expect(await inkAt(page, 260, 320)).toBe(true)
  await page.locator('#clear').tap()
  await expect.poll(() => inkAt(page, 260, 320)).toBe(false)
  await page.locator('#undo').tap()
  await expect.poll(() => inkAt(page, 260, 320)).toBe(true)
  await page.reload()
  await page.waitForSelector('body[data-ready]')
  expect(await inkAt(page, 260, 320)).toBe(false)
  expect(
    await page.evaluate(async () => (await indexedDB.databases()).map((x) => x.name)),
  ).not.toContain('writer-notebook')
})

test('the same curve survives a 64x pinch and switching between renderers', async ({ page }) => {
  await page.goto(trial)
  await page.waitForSelector('body[data-ready]')
  await page.getByRole('button', { name: '12.5%' }).tap()
  await page.evaluate(() => {
    const canvas = document.querySelector('#ink')!
    const send = (type: string, angle: number) =>
      canvas.dispatchEvent(
        new PointerEvent('pointer' + type, {
          pointerType: 'pen',
          pointerId: 6,
          buttons: type === 'up' ? 0 : 1,
          pressure: type === 'up' ? 0 : 0.5,
          clientX: 512 + 4 * Math.cos(angle),
          clientY: 384 + 4 * Math.sin(angle),
        }),
      )
    send('down', -Math.PI / 2)
    for (let i = -15; i <= 16; i++) send('move', (i * Math.PI) / 32)
    send('up', Math.PI / 2)
    const touch = (type: string, span: number) => {
      const contacts = span
        ? [-1, 1].map((side, identifier) => ({
            identifier,
            touchType: 'direct',
            clientX: 512 + (side * span) / 2,
            clientY: 384,
          }))
        : []
      const e = new Event('touch' + type, { cancelable: true })
      Object.assign(e, { touches: contacts, targetTouches: contacts })
      canvas.dispatchEvent(e)
    }
    touch('start', 10)
    touch('move', 640)
    touch('end', 0)
  })
  const max = page.getByRole('button', { name: '800%' })
  for (const name of ['Konva', 'Canvas 2D', 'Konva']) {
    await page.getByRole('button', { name, exact: true }).tap()
    await expect(max).toHaveAttribute('aria-pressed', 'true')
    for (const [x, y] of [
      [512, 128],
      [768, 384],
      [512, 640],
    ])
      expect(await inkAt(page, x, y)).toBe(true)
    expect(await inkAt(page, 512, 384)).toBe(false)
  }
  await page.getByRole('button', { name: '12.5%' }).tap()
  await max.tap()
  expect(await inkAt(page, 512, 384)).toBe(true)
})
