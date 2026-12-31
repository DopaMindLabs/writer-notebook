import { test, expect, type Page } from '@playwright/test'
import { examples, speeds } from '../benchmark/handwriting/trace.ts'

const demo = '/benchmark/handwriting/'
test.use({ deviceScaleFactor: 2, isMobile: true })

async function count(page: Page, name: string) {
  return page.evaluate(async (name) => {
    return await new Promise<number>((resolve, reject) => {
      const open = indexedDB.open(name)
      open.onsuccess = () => {
        const db = open.result
        const n = db.transaction('ink').objectStore('ink').count()
        n.onsuccess = () => {
          db.close()
          resolve(n.result)
        }
        n.onerror = () => reject(n.error)
      }
      open.onerror = () => reject(open.error)
    })
  }, name)
}

for (const example of ['logic', 'note'] as const) {
  test(`replay ${example} at three speeds and keep the notebook intact`, async ({
    page,
    browserName,
  }) => {
    test.setTimeout(50000)
    const errors: Error[] = []
    page.on('pageerror', (e) => errors.push(e))
    await page.goto('/')
    await page.waitForSelector('body[data-ready]')
    await page.mouse.click(460, 246)
    await expect.poll(() => count(page, 'writer-notebook')).toBe(1)
    await page.goto(demo)
    await page.waitForSelector('body[data-ready]')
    if (example === 'note') await page.locator('#note').tap()
    await expect(page.locator('#' + example)).toHaveAttribute('aria-pressed', 'true')
    const liftsPerLine = examples[example].strokes.length
    const results = page.locator('output[data-stats]')
    await expect(results).toHaveCount(speeds.length, { timeout: 35000 })
    const stats = await results.evaluateAll((rows) =>
      rows.map((row) => JSON.parse(row.getAttribute('data-stats')!)),
    )
    console.log(browserName, example, JSON.stringify(stats))
    for (const [i, row] of stats.entries()) {
      expect(row.strokes).toBe(liftsPerLine)
      expect(row.p95).toBeGreaterThan(0)
      expect(row.max).toBeGreaterThanOrEqual(row.p95)
      if (i) expect(row.samples).toBeLessThan(stats[i - 1].samples)
    }
    expect(await count(page, 'writer-handwriting-test')).toBe(speeds.length * liftsPerLine)
    expect(await count(page, 'writer-notebook')).toBe(1)
    if (example === 'logic') {
      // A stroke count alone can miss a clipped or invisible "o". Check the
      // ink on the paper around its loop and the empty space in the middle.
      const loops = await page.locator('.track').evaluateAll((tracks) => {
        const paper = document.querySelector<HTMLCanvasElement>('#paper')!
        const ctx = paper.getContext('2d')!
        const ratio = paper.width / paper.clientWidth
        return tracks.map((track) => {
          const box = track.getBoundingClientRect()
          const scale = Math.min(box.width / 130, box.height / 105, 2.3)
          const painted = (x: number, y: number) => {
            const px = (box.x + x * scale) * ratio
            const py = (box.y + box.height * 0.6 - 1 + y * scale) * ratio
            const pixels = ctx.getImageData(px - 6, py - 6, 13, 13).data
            return pixels.some((channel, i) => i % 4 === 0 && channel < 150)
          }
          return [
            painted(17, -8),
            painted(34, -22),
            painted(37, -15),
            painted(22, 0),
            painted(27, -11),
          ]
        })
      })
      for (const loop of loops) expect(loop).toEqual([true, true, true, true, false])
    }
    await page.locator('#play').tap()
    await expect(results).toHaveCount(0)
    await page.locator('#play').tap()
    await expect(page.locator('#play')).toHaveAccessibleName('Resume')
    await page.locator('#play').tap()
    await expect(page.locator('#play')).toHaveAccessibleName('Pause')
    expect(errors).toEqual([])
  })
}
test('Try Pencil counts raw contacts and strokes without storing test writing', async ({
  page,
}) => {
  await page.goto(demo + '#pencil')
  await page.waitForSelector('body[data-ready]')
  await expect(page.locator('#manual')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('#pencil').tap()
  await page.touchscreen.tap(420, 400)
  await page.evaluate(() => {
    const canvas = document.querySelector('#ink')!
    function pen(type: string, id: number, x: number) {
      const down = type === 'down' || type === 'move'
      canvas.dispatchEvent(
        new PointerEvent('pointer' + type, {
          pointerType: 'pen',
          pointerId: id,
          clientX: x,
          clientY: 400,
          pressure: down ? 0.6 : 0,
          buttons: down ? 1 : 0,
        }),
      )
    }
    const t = { identifier: 99, clientX: 200, clientY: 400, touchType: 'stylus' }
    pen('down', 1, 200)
    const touch = new Event('touchstart', { cancelable: true })
    Object.assign(touch, { targetTouches: [t], touches: [t], changedTouches: [t] })
    if (canvas.dispatchEvent(touch)) throw new Error('Unclaimed stylus touch')
    pen('move', 1, 250)
    pen('down', 2, 300)
    pen('up', 2, 350)
    pen('down', 3, 380)
    pen('cancel', 3, 390)
    pen('move', 4, 420)
    pen('up', 4, 470)
  })
  await expect(page.locator('#touches')).toHaveText('1')
  await expect(page.locator('#downs')).toHaveText('3')
  await expect(page.locator('#ups')).toHaveText('2')
  await expect(page.locator('#written')).toHaveText('4')
  await expect(page.locator('#cancelled')).toHaveText('1')
  expect(await count(page, 'writer-handwriting-test')).toBe(0)
  await page.locator('#clear').tap()
  await expect(page.locator('#written')).toHaveText('0')
  await page.locator('#demo').tap()
  await expect(page.locator('#play')).toHaveAccessibleName('Pause')
})
