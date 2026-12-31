import { test, expect } from '@playwright/test'
import { resolve } from 'node:path'

test('custom washes render from the public package across tiles, zoom, history and PNG export', async ({
  page,
}) => {
  await page.route('**/paint.html', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><canvas style="width:820px;height:340px"></canvas>',
    }),
  )
  await page.route('**/drawing.js', (r) =>
    r.fulfill({ path: resolve('packages/drawing-engine/dist/index.js') }),
  )
  await page.goto('/paint.html')
  const result = await page.evaluate(async () => {
    const entry = './drawing.js'
    const {
      createDrawing,
      defineBrush,
      watercolour,
    }: typeof import('@dopamindlabs/drawing-engine') = await import(entry)
    const canvas = document.querySelector('canvas')!
    const indigo = defineBrush({
      ...watercolour,
      id: 'indigo',
      colour: '#352260',
      width: 60,
      wetness: 0.83,
      flow: 0.62,
    })
    const pad = createDrawing(canvas, { tool: watercolour })
    const gl = canvas.getContext('webgl2')!
    function red(x: number, y: number, n = 1) {
      const buf = new Uint8Array(4 * n)
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null)
      gl.readPixels(x, canvas.height - 1 - y, n, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf)
      return Array.from(buf).filter((_, i) => i % 4 === 0)
    }
    const line = (y: number, time: number) => [
      { x: 70, y, p: 0.56, time: 0 },
      { x: 750, y, p: 0.56, time },
    ]
    const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length
    const changes: string[] = []
    pad.on('toolChanged', (t) => changes.push(t.preset?.id ?? ''))
    pad.setBrush(indigo)
    pad.setThickness(64)
    const slow = line(80, 4000)
    const blank = red(512, 80)[0]
    pad.addStroke(slow)
    pad.addStroke(line(180, 120), indigo)
    pad.addStroke(line(280, 300), defineBrush({ ...indigo, id: 'clear', flow: 0 }))
    const read = () => red(240, 80, 480)
    const a = read()
    const fast = avg(red(240, 180, 480))
    const clear = avg(red(240, 280, 480))
    pad.addStroke(slow)
    const layered = avg(read())
    pad.undo()
    pad.flush()
    const undone = read()
    pad.redo()
    pad.flush()
    const redone = avg(read())
    pad.setView({ x: 0, y: 0, zoom: 0.125 })
    pad.flush()
    const small = red(64, 10)[0]
    pad.setView({ x: 480, y: 60, zoom: 8 })
    pad.flush()
    const large = red(256, 160)[0]
    pad.setView({ x: 0, y: 0, zoom: 1 })
    pad.flush()
    const snapshot = pad.snapshot()
    const active = pad.brush
    const png = await pad.exportPNG()
    const img = new Image()
    img.src = URL.createObjectURL(png)
    await img.decode()
    const copy = document.createElement('canvas')
    copy.width = img.width
    copy.height = img.height
    const ctx = copy.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    const row = ctx.getImageData(img.width / 2, 0, 1, img.height).data
    let painted = 0
    for (let i = 0; i < row.length; i += 4) if (row[i] < 205) painted++
    URL.revokeObjectURL(img.src)
    pad.dispose()
    const restored = createDrawing(canvas, snapshot)
    const after = avg(read())
    const hit = restored.hitTest({ x: 512, y: 80 })[0]?.kind
    restored.dispose()
    return {
      error: gl.getError(),
      changes,
      active,
      blank,
      slow: avg(a),
      fast,
      clear,
      layered,
      redone,
      small,
      large,
      after,
      hit,
      painted,
      range: Math.max(...a) - Math.min(...a),
      seam: Math.max(...undone.slice(268, 276)),
      diff: avg(a.map((v, i) => Math.abs(v - undone[i]))),
    }
  })
  expect(result.error).toBe(0)
  expect(result.changes).toEqual(['indigo', 'indigo'])
  expect(result.active).toMatchObject({ id: 'indigo', width: 64, wetness: 0.83, flow: 0.62 })
  expect(result.slow).toBeLessThan(result.fast - 15)
  expect(result.fast).toBeLessThan(result.blank - 10)
  expect(result.clear).toEqual(result.blank)
  expect(result.range).toBeGreaterThan(12)
  expect(result.seam).toBeLessThan(result.blank - 15)
  expect(result.layered).toBeLessThan(result.slow - 15)
  expect(result.diff).toBeLessThan(2)
  expect(Math.abs(result.layered - result.redone)).toBeLessThan(2)
  expect(Math.abs(result.layered - result.after)).toBeLessThan(2)
  expect(Math.max(result.small, result.large)).toBeLessThan(result.blank - 10)
  expect(result.hit).toBe('ink')
  expect(result.painted).toBeGreaterThan(100)
})

test('Notebook uses the public brush definition for live Pencil input and retains wash settings', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.goto('/')
  await page.waitForSelector('body[data-ready]')
  await page.tap('#draw')
  await expect(page.locator('#brushes button').first()).toHaveText('Watercolour')
  await page.tap('[data-brush=watercolour]')
  await page.tap('#colour')
  await expect(page.locator('#washSettings')).toBeVisible()
  await page.locator('#wash-flow').fill('66')
  await page.locator('#wash-wetness').fill('81')
  await page.locator('#wash-granulation').fill('12')
  await page.locator('#wash-pooling').fill('87')
  await page.tap('#doneColour')
  const draw = async (y: number) =>
    page.evaluate(async (y) => {
      const canvas = document.querySelector<HTMLCanvasElement>('#board')!
      function send(type: string, i: number) {
        const event = new PointerEvent(type, {
          bubbles: true,
          button: 0,
          buttons: type === 'pointerup' ? 0 : 1,
          pointerId: 73,
          pointerType: 'pen',
          clientX: 100 + 4 * i,
          clientY: y,
          tiltX: 48,
          pressure: type === 'pointerup' ? 0 : 0.2 + i / 320,
        })
        Object.defineProperty(event, 'timeStamp', { value: 12 * i })
        canvas.dispatchEvent(event)
      }
      send('pointerdown', 0)
      for (let i = 1; i <= 200; i++) {
        send('pointermove', i)
        if (i % 50 === 0) await new Promise(requestAnimationFrame)
      }
      send('pointerup', 200)
      await new Promise(requestAnimationFrame)
      return canvas.getContext('webgl2')!.getError()
    }, y)
  expect(await draw(220)).toBe(0)
  await page.keyboard.press('p')
  expect(await draw(380)).toBe(0)
  await page.keyboard.press('w')
  expect(await draw(520)).toBe(0)
  const saved = () =>
    page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((ok, fail) => {
        const req = indexedDB.open('writer-board-webgl')
        req.onsuccess = () => ok(req.result)
        req.onerror = () => fail(req.error)
      })
      const data = db.transaction('objects').objectStore('objects').getAll()
      const items = await new Promise<import('@dopamindlabs/drawing-engine').Item[]>((ok, fail) => {
        data.onsuccess = () => ok(data.result)
        data.onerror = () => fail(data.error)
      })
      db.close()
      return items
        .sort((a, b) => a.order - b.order)
        .map((item) =>
          item.kind === 'ink'
            ? { brush: item.brush, blocks: item.parts.length, tilt: item.parts[0].wash?.dabs[4] }
            : null,
        )
    })
  await expect.poll(async () => (await saved()).length).toBe(3)
  const strokes = await saved()
  for (const i of [0, 2]) {
    expect(strokes[i]?.brush).toMatchObject({
      id: 'notebook-wash',
      tip: 'watercolour',
      flow: 0.66,
      wetness: 0.81,
      granulation: 0.12,
      pooling: 0.87,
    })
    expect(strokes[i]?.blocks).toBeGreaterThan(1)
    expect(strokes[i]?.tilt).toBeGreaterThan(0.1)
  }
  expect(strokes[1]?.tilt).toBeUndefined()
  const read = () =>
    page.evaluate(async () => {
      await new Promise(requestAnimationFrame)
      const canvas = document.querySelector<HTMLCanvasElement>('#board')!
      const gl = canvas.getContext('webgl2')!
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null)
      const pixels = new Uint8Array(4 * 420)
      return [220, 520].map((y) => {
        gl.readPixels(350, canvas.height - y - 1, 420, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
        let colour = 0
        for (let i = 0; i < pixels.length; i += 4) colour += pixels[i + 2] - pixels[i]
        return colour / 420
      })
    })
  const before = await read()
  await page.reload()
  await page.waitForSelector('body[data-ready]')
  const after = await read()
  before.forEach((v, i) => {
    expect(v).toBeGreaterThan(18)
    expect(Math.abs(v - after[i])).toBeLessThan(2)
  })
  await page.keyboard.press('w')
  await page.tap('#colour')
  await expect(page.locator('#wash-wetness')).toHaveValue('81')
  await page.tap('#washReset')
  await expect(page.locator('#wash-wetness')).toHaveValue('68')
  await expect(page.locator('#wash-flow')).toHaveValue('74')
  await page.tap('#doneColour')
  await page.keyboard.press('p')
  await page.tap('#colour')
  await expect(page.locator('#washSettings')).toBeHidden()
  expect(errors).toEqual([])
})
