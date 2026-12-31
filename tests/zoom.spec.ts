import { test, expect, type Page } from '@playwright/test'

test.use({ viewport: { width: 1024, height: 768 }, deviceScaleFactor: 2, isMobile: true })

async function pinch(page: Page, initial: number, final: number) {
  await page.evaluate(
    async ([initial, final]) => {
      const canvas = document.querySelector('#ink')!
      function send(type: string, span: number) {
        const contacts = span
          ? [-1, 1].map((side, identifier) => ({
              identifier,
              clientX: 512 + (side * span) / 2,
              clientY: 384,
              touchType: 'direct',
            }))
          : []
        const e = new Event('touch' + type, { cancelable: true })
        Object.assign(e, { touches: contacts, targetTouches: contacts })
        canvas.dispatchEvent(e)
      }
      send('start', initial)
      send('move', final)
      send('end', 0)
      await new Promise(requestAnimationFrame)
    },
    [initial, final],
  )
}

// The central arc runs from (-6, 0) to (6, 0) with control point (0, -8).
// After 64x magnification its centreline is y = 128 + (x - 512)^2 / 576.
// Measure the pixels actually painted across three tile boundaries.
async function measure(page: Page) {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('#paper')!
    const { width, data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    const blank = data[0]
    const scale = canvas.width / 1024
    const errors = []
    const widths = []
    for (let x = 170 * scale; x < 854 * scale; x++) {
      const expected = 128 + ((x + 0.5) / scale - 512) ** 2 / 576
      const centre = Math.floor(expected * scale)
      let total = 0,
        sum = 0
      for (let y = centre - 20 * scale; y <= centre + 20 * scale; y++) {
        const weight = Math.max(0, blank - data[4 * (y * width + x)])
        total += weight
        sum += weight * (y + 0.5)
      }
      if (!total) throw new Error('Gap at column ' + x)
      errors.push(Math.abs(sum / total / scale - expected))
      // Convert the vertical slice to width along the curve's normal.
      const slope = ((x + 0.5) / scale - 512) / 288
      const ink = blank - data[4 * (centre * width + x)]
      widths.push(total / ink / scale / Math.hypot(1, slope))
    }
    errors.sort((a, b) => a - b)
    const jumps = widths.slice(1).map((w, i) => Math.abs(w - widths[i]))
    return {
      p95: errors[Math.floor(errors.length * 0.95)],
      peak: errors.at(-1)!,
      left: widths[0],
      right: widths.at(-1)!,
      maxJump: Math.max(...jumps),
    }
  })
}

for (const tool of ['Pen', 'Pencil']) {
  test(`${tool} curves stay smooth after writing at minimum zoom and pinching to maximum`, async ({
    page,
    browserName,
  }) => {
    await page.goto('/')
    await page.waitForSelector('body[data-ready]')
    // A ruled line changes the colour underneath translucent pencil ink.
    await page.locator('#more').tap()
    await page.getByRole('button', { name: 'Blank' }).tap()
    if (tool === 'Pencil') await page.getByRole('button', { name: 'Pencil', exact: true }).tap()
    await pinch(page, 320, 40)
    await expect(page.locator('#zoom')).toHaveText('13%')
    await page.evaluate((tool) => {
      const canvas = document.querySelector('#ink')!
      const points = [
        [-18, 8],
        [-12, 8],
        [0, -8],
        [12, 8],
        [18, 8],
        [18, 8],
      ]
      points.forEach(([x, y], i) => {
        const type = i === 0 ? 'down' : i === points.length - 1 ? 'up' : 'move'
        canvas.dispatchEvent(
          new PointerEvent('pointer' + type, {
            pointerId: 7,
            pointerType: 'pen',
            clientX: 512 + x,
            clientY: 384 + y,
            pressure: type === 'up' ? 0 : tool === 'Pen' ? 0.5 : [0.08, 0.12, 0.43, 0.98, 0.98][i],
            buttons: type === 'up' ? 0 : 1,
          }),
        )
      })
    }, tool)
    await pinch(page, 10, 640)
    await expect(page.locator('#zoom')).toHaveText('800%')
    const drawn = await measure(page)
    await page.reload()
    await page.waitForSelector('body[data-ready]')
    const restored = await measure(page)
    console.log(browserName, tool, { drawn, restored })
    for (const result of [drawn, restored]) {
      expect(result.p95).toBeLessThan(0.35)
      expect(result.peak).toBeLessThan(0.6)
      expect(result.maxJump).toBeLessThan(0.6)
      if (tool === 'Pencil') expect(result.right).toBeGreaterThan(result.left + 3)
    }
  })
}

// A small loop with unevenly spaced Pencil samples. At 64x, repeated
// averaging can flatten the sections where the pen travelled fastest.
test('changing speed through a small loop keeps the curve round at maximum zoom', async ({
  page,
}) => {
  await page.goto('/')
  await page.waitForSelector('body[data-ready]')
  await page.locator('#more').tap()
  await page.getByRole('button', { name: 'Blank' }).tap()
  await pinch(page, 320, 40)
  const radius = 4.7
  await page.evaluate((radius) => {
    const canvas = document.querySelector('#ink')!
    function send(type: string, angle: number) {
      canvas.dispatchEvent(
        new PointerEvent('pointer' + type, {
          pointerId: 7,
          pointerType: 'pen',
          clientX: 512 + radius * Math.cos(angle),
          clientY: 384 + radius * Math.sin(angle),
          pressure: type === 'up' ? 0 : 0.42 + 0.14 * Math.sin(angle * 3),
          buttons: type === 'up' ? 0 : 1,
        }),
      )
    }
    let angle = -0.78 * Math.PI
    send('down', angle)
    for (let i = 0; ; i++) {
      const step = 0.6 * (1 + 0.58 * Math.sin(i * 0.77) + 0.12 * Math.cos(i * 0.35))
      if (angle + step / radius > 1.05 * Math.PI) break
      angle += step / radius
      send('move', angle)
    }
    send('up', angle)
  }, radius)
  await pinch(page, 10, 640)
  await expect(page.locator('#zoom')).toHaveText('800%')
  const peak = await page.evaluate((radius) => {
    const canvas = document.querySelector<HTMLCanvasElement>('#paper')!
    const { width, data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    const scale = width / 1024
    let peak = 0
    // Locate the painted centreline along each radius, away from the caps.
    for (let i = -103; i <= 103; i++) {
      const angle = i * 0.02
      let weight = 0,
        sum = 0
      for (let d = -25; d <= 25; d += 0.25) {
        const x = Math.floor((512 + (radius + d) * Math.cos(angle)) * scale)
        const y = Math.floor((384 + (radius + d) * Math.sin(angle)) * scale)
        const ink = Math.max(0, data[0] - data[4 * (y * width + x)])
        sum += d * ink
        weight += ink
      }
      if (!weight) throw new Error('Gap at angle ' + angle)
      peak = Math.max(peak, Math.abs(sum / weight))
    }
    return peak
  }, radius * 64)
  expect(peak).toBeLessThan(1)
})
