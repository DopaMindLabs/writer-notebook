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
  await page.locator('[data-engine=konva]').tap()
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
  for (const name of ['Smooth', 'Konva', 'Canvas 2D', 'Konva', 'Smooth']) {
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

test('overlapping pen batches match a single pass in every view after zooming in', async ({
  page,
}) => {
  await page.goto(trial)
  await page.waitForSelector('body[data-ready]')
  const results = await page.evaluate(async () => {
    const canvas = document.querySelector('#ink')!
    const frame = () => new Promise(requestAnimationFrame)
    const click = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!.click()
    function pen(type: string, i: number, time = i) {
      const angle = -1.24 + (2.48 * i) / 32
      const e = new PointerEvent('pointer' + type, {
        pointerId: 7,
        pointerType: 'pen',
        clientX: 512 + 55 * Math.sin(angle),
        clientY: 384 + 55 * (1 - Math.cos(angle)),
        pressure: type === 'up' ? 0 : 0.6,
        buttons: type === 'up' ? 0 : 1,
      })
      // Four different positions per rounded timestamp.
      Object.defineProperty(e, 'timeStamp', { value: 1000 + 16 * Math.ceil(time / 4) })
      return e
    }
    function draw(replay: boolean) {
      canvas.dispatchEvent(pen('down', 0))
      if (replay) {
        for (let i = 4; i <= 32; i += 4) {
          const batch = []
          for (let k = Math.max(1, i - 7); k <= i; k++) batch.push(pen('move', k))
          // The summary is an earlier position in this batch.
          const e = pen('move', i - 3, i)
          Object.defineProperty(e, 'getCoalescedEvents', { value: () => batch })
          canvas.dispatchEvent(e)
        }
      } else {
        for (let i = 1; i <= 32; i++) canvas.dispatchEvent(pen('move', i))
      }
      canvas.dispatchEvent(pen('up', 32, 33))
    }
    const pixels = (engine: string) => {
      click('[data-engine=' + engine + ']')
      const paper = document.querySelector<HTMLCanvasElement>('#surface canvas')!
      return paper.getContext('2d')!.getImageData(200, 320, 1648, 820).data
    }
    const reference: Record<string, Uint8ClampedArray> = {}
    const matches: Record<string, boolean> = {}
    for (const replay of [false, true]) {
      click('[data-zoom="0.125"]')
      // The second pass starts in Canvas. First request the fitted curve
      // after zooming, so this also checks the stored capture scale.
      draw(replay)
      click('[data-zoom="1"]')
      await frame()
      for (const engine of ['smooth', 'konva', 'canvas']) {
        const data = pixels(engine)
        if (!replay) {
          const centre = 4 * (448 * 1648 + 824)
          if (data[centre] > 150 || data[centre + 3] < 110)
            throw new Error('Empty ' + engine + ' arc')
          reference[engine] = data
        } else matches[engine] = data.every((v, i) => v === reference[engine][i])
      }
      if (!replay) {
        click('#clear')
        await frame()
      }
    }
    return matches
  })
  await expect(page.locator('#samples')).toHaveText('Last stroke · 33 points · 28 repeats skipped')
  expect(results).toEqual({ smooth: true, konva: true, canvas: true })
})

test('Smooth keeps the live stroke stable on lift and erases the visible curve', async ({
  page,
}) => {
  await page.goto(trial)
  await page.waitForSelector('body[data-ready]')
  const smooth = page.locator('[data-engine=smooth]')
  await expect(smooth).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: '12.5%' }).tap()
  const stable = await page.evaluate(() => {
    const canvas = document.querySelector('#ink')!
    const send = (type: string, i: number) =>
      canvas.dispatchEvent(
        new PointerEvent('pointer' + type, {
          pointerType: 'pen',
          pointerId: 7,
          buttons: type === 'up' ? 0 : 1,
          pressure: type === 'up' ? 0 : 0.6,
          clientX: 512 + i,
          clientY: 384 + Math.abs(i % 2),
        }),
      )
    const pixels = (i: number) =>
      document
        .querySelectorAll<HTMLCanvasElement>('#surface canvas')
        [i].getContext('2d')!
        .getImageData(940, 760, 168, 16).data
    send('down', -34)
    for (let i = -33; i <= 34; i++) send('move', i)
    const preview = pixels(1)
    send('up', 34)
    const committed = pixels(0)
    return preview.some((v) => v > 0) && preview.every((v, i) => v === committed[i])
  })
  expect(stable).toBe(true)
  await expect(page.locator('#samples')).toContainText('69 points')
  await page.getByRole('button', { name: '800%' }).tap()
  // The fit runs midway between the two rows. At 64x scale each raw
  // sample is 32 CSS pixels above or below the fitted centreline.
  expect(await inkAt(page, 512, 416)).toBe(true)
  expect(await inkAt(page, 512, 384)).toBe(false)
  const original = page.locator('[data-engine=konva]')
  await original.tap()
  expect(await inkAt(page, 512, 384)).toBe(true)
  expect(await inkAt(page, 512, 416)).toBe(false)
  await smooth.tap()
  expect(await inkAt(page, 512, 416)).toBe(true)
  await page.locator('#erase').tap()
  await pen(page, 'down', 512, 416)
  await pen(page, 'up', 512, 416)
  await expect.poll(() => inkAt(page, 512, 416)).toBe(false)
  await original.tap()
  await page.locator('#undo').tap()
  await expect.poll(() => inkAt(page, 512, 384)).toBe(true)
  await smooth.tap()
  expect(await inkAt(page, 512, 416)).toBe(true)
})
