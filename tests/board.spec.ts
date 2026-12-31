import { test, expect, type Page } from '@playwright/test'

test.use({ viewport: { width: 1024, height: 768 }, deviceScaleFactor: 2, isMobile: true })

async function pinch(page: Page, initial: number, final: number) {
  await page.evaluate(
    async ([initial, final]) => {
      const canvas = document.querySelector('#board')!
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

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (e) => {
    throw e
  })
  await page.goto('/')
  await page.waitForSelector('body[data-ready]')
})

async function pixels(page: Page, positions: number[][]) {
  const result = await page.evaluate(async (coords) => {
    await new Promise(requestAnimationFrame)
    const canvas = document.querySelector<HTMLCanvasElement>('#board')!
    const gl = canvas.getContext('webgl2')!
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null)
    const pixel = new Uint8Array(4)
    const colours = coords.map(([x, y]) => {
      const d = canvas.width / canvas.clientWidth
      gl.readPixels(
        Math.floor(x * d),
        canvas.height - 1 - Math.floor(y * d),
        1,
        1,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        pixel,
      )
      return Array.from(pixel)
    })
    return { colours, error: gl.getError() }
  }, positions)
  expect(result.error).toEqual(0)
  return result.colours
}

async function saved(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, fail) => {
      const open = indexedDB.open('writer-board-webgl')
      open.onsuccess = () => ok(open.result)
      open.onerror = () => fail(open.error)
    })
    const req = db.transaction('objects').objectStore('objects').getAll()
    const items = await new Promise<any[]>((ok, fail) => {
      req.onsuccess = () => ok(req.result)
      req.onerror = () => fail(req.error)
    })
    db.close()
    return items
      .sort((a, b) => a.order - b.order)
      .map((i) => ({
        kind: i.kind,
        text: i.text,
        minX: i.minX,
        minY: i.minY,
        width: i.maxX - i.minX,
        spans: i.parts?.reduce((n: number, p: { data: Float64Array }) => n + p.data.length / 12, 0),
      }))
  })
}

async function stroke(page: Page, positions: number[][], split = false) {
  await page.evaluate(
    async ({ positions, split }) => {
      const canvas = document.querySelector('#board')!
      const send = (type: string, [x, y, p = 0.5]: number[]) =>
        canvas.dispatchEvent(
          new PointerEvent('pointer' + type, {
            pointerId: 7,
            pointerType: 'pen',
            clientX: x,
            clientY: y,
            buttons: type === 'up' ? 0 : 1,
            pressure: type === 'up' ? 0 : p,
          }),
        )
      for (let i = 0; i < positions.length; i++) {
        send(i ? 'move' : 'down', positions[i])
        if (split && i % 60 === 0) await new Promise(requestAnimationFrame)
      }
      send('up', positions[positions.length - 1])
    },
    { positions, split },
  )
}

test('pen capture recovers a missed down, deduplicates coalesced input and discards predictions', async ({
  page,
}) => {
  await page.evaluate(() => {
    const canvas = document.querySelector('#board')!
    function event(type: string, x: number, t: number, pressure = 0.65) {
      const e = new PointerEvent('pointer' + type, {
        pointerType: 'pen',
        pointerId: 56,
        clientX: x,
        clientY: 312,
        pressure,
        buttons: pressure ? 1 : 0,
      })
      Object.defineProperty(e, 'timeStamp', { value: t })
      return e
    }
    canvas.dispatchEvent(event('move', 70, 1, 0))
    const a = event('move', 100, 2),
      b = event('move', 140, 2),
      c = event('move', 200, 3)
    Object.defineProperty(b, 'getCoalescedEvents', { value: () => [a, b] })
    Object.defineProperty(c, 'getCoalescedEvents', { value: () => [a, b, c] })
    Object.defineProperty(c, 'getPredictedEvents', { value: () => [event('move', 220, 6)] })
    canvas.dispatchEvent(b)
    canvas.dispatchEvent(c)
    canvas.dispatchEvent(event('up', 200, 4, 0))
    for (let i = 0; i < 32; i++) {
      canvas.dispatchEvent(event('down', 230 + i * 20, 5 + i * 2))
      canvas.dispatchEvent(event('up', 230 + i * 20, 6 + i * 2, 0))
    }
  })
  const rows = await saved(page)
  expect(rows).toHaveLength(33)
  expect(rows[0].spans).toBe(2)
  expect(rows[0].minX).toBeGreaterThan(98)
  const [hover, ink, guess, dot] = await pixels(page, [
    [70, 312],
    [156, 312],
    [205, 312],
    [850, 312],
  ])
  expect(hover[0]).toBeGreaterThan(200)
  expect(ink[0]).toBeLessThan(60)
  expect(guess[0]).toBeGreaterThan(200)
  expect(dot[0]).toBeLessThan(60)
  await expect(page.locator('#finger')).not.toBeChecked()
  await page.locator('button[data-tool=eraser]').click()
  await stroke(page, [
    [120, 260],
    [120, 400],
  ])
  expect(await saved(page)).toHaveLength(32)
  await page.locator('#undo').click()
  expect(await saved(page)).toHaveLength(33)
  await page.locator('#redo').click()
  expect(await saved(page)).toHaveLength(32)
})

test('minimum zoom samples reconstruct smoothly at 800% across tiles and after reload', async ({
  page,
}) => {
  await page.locator('#more').tap()
  await page.locator('[data-paper=blank]').tap()
  await pinch(page, 320, 40)
  await expect(page.locator('#actual')).toHaveText('12.5%')
  // Digitisation noise of one input pixel would become a 64px step if magnified verbatim.
  await stroke(
    page,
    Array.from({ length: 97 }, (_, i) => [464 + i, 384 + (i % 2)]),
  )
  await pinch(page, 10, 640)
  await expect(page.locator('#actual')).toHaveText('800%')
  const sample = async () =>
    page.evaluate(() => {
      const c = document.querySelector<HTMLCanvasElement>('#board')!
      const gl = c.getContext('webgl2')!
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null)
      const w = c.width,
        h = 200,
        data = new Uint8Array(w * h * 4)
      gl.readPixels(0, c.height - 484 * 2, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data)
      let drift = 0,
        step = 0,
        prior = 0
      for (let x = 28; x < w - 28; x++) {
        let weight = 0,
          total = 0
        for (let i = 0; i < h; i++) {
          const ink = Math.max(0, 250 - data[(w * i + x) * 4])
          weight += ink
          total += ink * (484 - (i + 0.5) / 2)
        }
        if (!weight) throw Error('Missing ink at ' + x)
        const centre = total / weight
        drift = Math.max(drift, Math.abs(centre - 416))
        if (prior) step = Math.max(step, Math.abs(centre - prior))
        prior = centre
      }
      return { drift, step, error: gl.getError() }
    })
  const before = await sample()
  await page.reload()
  await page.waitForSelector('body[data-ready]')
  await expect(page.locator('#actual')).toHaveText('800%')
  const after = await sample()
  for (const measurement of [before, after]) {
    expect(measurement.error).toBe(0)
    expect(measurement.drift).toBeLessThan(1)
    expect(measurement.step).toBeLessThan(0.2)
  }
})

test('one continuous marker stroke has uniform coverage across loops and tile seams', async ({
  page,
}) => {
  await page.locator('button[data-tool=marker]').click()
  const line = Array.from({ length: 301 }, (_, i) => [110 + i * 2.6, 340, 0.24 + i / 500])
  await stroke(page, [...line, ...line.slice().reverse()], true)
  const samples = [
    [190, 340],
    [256, 340],
    [512, 340],
    [768, 340],
    [850, 340],
  ]
  const check = async () => {
    for (const [, , blue] of await pixels(page, samples)) {
      expect(blue).toBeGreaterThanOrEqual(175)
      expect(blue).toBeLessThanOrEqual(180)
    }
  }
  await check()
  await stroke(page, [
    [512, 310],
    [512, 380],
  ])
  expect((await pixels(page, [[512, 340]]))[0][2]).toBeLessThan(148)
  await page.locator('#undo').click()
  await check()
  await page.reload()
  await page.waitForSelector('body[data-ready]')
  await check()
})

async function drag(page: Page, x: number, y: number, dx: number, dy: number) {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 4 })
  await page.mouse.up()
}

test('ink, sticky notes, text, shapes and images share editing, history and export', async ({
  page,
}) => {
  await stroke(page, [
    [210, 530],
    [350, 530],
    [450, 530],
  ])
  await page.locator('#note').click()
  const editor = page.locator('#editor')
  await editor.fill('Review')
  await editor.press('Control+Enter')
  await drag(page, 512, 384, -290, -100)
  await page.locator('#edit').click()
  await editor.fill('Review tomorrow')
  await editor.press('Control+Enter')
  await page.locator('#text').click()
  await editor.fill('Plans')
  await editor.press('Control+Enter')
  await page.locator('#shape').click()
  await page.locator('[data-shape=ellipse]').click()
  const image = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 100
    c.height = 100
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#ff2554'
    ctx.fillRect(0, 0, 100, 100)
    return c.toDataURL().split(',')[1]
  })
  await page.locator('#upload').setInputFiles({
    name: 'swatch.png',
    mimeType: 'image/png',
    buffer: Buffer.from(image, 'base64'),
  })
  await expect.poll(async () => (await saved(page)).length).toBe(5)
  const initial = await saved(page)
  expect(initial.map((x) => x.kind)).toEqual(['ink', 'note', 'text', 'ellipse', 'image'])
  expect(initial[1].text).toBe('Review tomorrow')
  expect(initial[1].minX).toBeCloseTo(112, 1)
  await drag(page, 562, 434, 50, 50)
  expect((await saved(page))[4].width).toBeCloseTo(150)
  await drag(page, 80, 135, 640, 450)
  await page.locator('#copy').click()
  expect(await saved(page)).toHaveLength(10)
  await page.locator('#undo').click()
  expect(await saved(page)).toHaveLength(5)
  await page.reload()
  await page.waitForSelector('body[data-ready]')
  await expect.poll(async () => (await pixels(page, [[512, 384]]))[0][1]).toBeLessThan(45)
  const [note, ink] = await pixels(page, [
    [200, 280],
    [350, 530],
  ])
  expect(note.slice(0, 3)).toEqual([255, 235, 153])
  expect(ink[0]).toBeLessThan(60)
  // Pan until none of the objects is visible, then verify the actual exported PNG.
  await page.locator('button[data-tool=hand]').click()
  await drag(page, 79, 265, 730, 180)
  await page.locator('#more').click()
  const downloading = page.waitForEvent('download')
  await page.locator('#export').click()
  const download = await downloading
  const { readFile } = await import('node:fs/promises')
  const file = await readFile(await download.path())
  expect(download.suggestedFilename()).toMatch(/Notebook-.*\.png$/)
  const exported = await page.evaluate(async (data) => {
    const img = new Image()
    img.src = 'data:image/png;base64,' + data
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.width
    c.height = img.height
    const ctx = c.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    const { data: bytes } = ctx.getImageData(0, 0, c.width, c.height)
    let red = 0,
      ink = 0,
      yellow = 0
    for (let i = 0; i < bytes.length; i += 4) {
      if (bytes[i] === 255 && bytes[i + 1] === 37) red++
      if (bytes[i] < 60) ink++
      if (bytes[i] === 255 && bytes[i + 1] === 235) yellow++
    }
    return { red, ink, yellow }
  }, file.toString('base64'))
  expect(exported.ink).toBeGreaterThan(500)
  expect(exported.red).toBeGreaterThan(10000)
  expect(exported.yellow).toBeGreaterThan(10000)
})

test('interrupted touch leaves no ink, and the board recovers after graphics context loss', async ({
  page,
}) => {
  await page.evaluate(() => {
    const c = document.getElementById('board')!
    const touch = (type: string, pointerId: number, x: number) =>
      c.dispatchEvent(
        new PointerEvent('pointer' + type, {
          pointerType: 'touch',
          pointerId,
          clientX: x,
          clientY: 384,
          buttons: type === 'up' ? 0 : 1,
        }),
      )
    touch('down', 8, 350)
    touch('move', 8, 385)
    touch('down', 9, 625)
    touch('move', 9, 680)
    touch('up', 8, 385)
    touch('up', 9, 680)
  })
  expect(await saved(page)).toHaveLength(0)
  await expect(page.locator('#actual')).not.toHaveText('100%')
  await page.locator('#actual').click()
  await stroke(page, [
    [300, 300],
    [560, 300],
  ])
  const restored = await page.evaluate(async () => {
    const canvas = document.querySelector<HTMLCanvasElement>('#board')!
    const ext = canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')
    if (!ext) return false
    const lost = new Promise<void>((ok) =>
      canvas.addEventListener('webglcontextlost', () => ok(), { once: true }),
    )
    ext.loseContext()
    await lost
    await new Promise((resolve) => setTimeout(resolve, 200))
    ext.restoreContext()
    return true
  })
  if (!restored)
    test.info().annotations.push({ type: 'WebGL', description: 'Loss extension unavailable' })
  await page.waitForSelector('body[data-ready]')
  expect((await pixels(page, [[400, 300]]))[0][0]).toBeLessThan(70)
  await page.locator('#focus').click()
  await expect(page.locator('#dock')).toBeHidden()
  await page.locator('#focus').click()
  for (const width of [320, 375, 768, 820, 1024]) {
    await page.setViewportSize({ width, height: 780 })
    expect(
      await page.evaluate(() => {
        const rect = (id: string) => document.getElementById(id)!.getBoundingClientRect()
        const dock = rect('dock')
        return (
          dock.left >= 0 &&
          dock.right <= innerWidth &&
          (dock.top >= rect('history').bottom ||
            (dock.left >= rect('home').right && dock.right <= rect('history').left))
        )
      }),
    ).toBe(true)
  }
})

test('offline launch restores the same writing and the saved view', async ({ page, context }) => {
  await page.locator('#in').click()
  await stroke(page, [
    [180, 300],
    [560, 300],
  ])
  expect(await saved(page)).toHaveLength(1)
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await context.setOffline(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForSelector('body[data-ready]')
  await expect(page.locator('#actual')).toHaveText('141%')
  expect((await pixels(page, [[300, 300]]))[0][0]).toBeLessThan(80)
  await stroke(page, [
    [230, 420],
    [300, 420],
  ])
  expect(await saved(page)).toHaveLength(2)
})

test('pressure stays continuous through a quantised 64x bend on the pencil', async ({ page }) => {
  await page.locator('#more').tap()
  await page.locator('[data-paper=blank]').tap()
  await page.locator('button[data-tool=pencil]').tap()
  await pinch(page, 320, 40)
  const samples = Array.from({ length: 51 }, (_, index) => {
    const x = index - 25
    return [512 + x, 384 + Math.round(28 - Math.sqrt(28 ** 2 - x * x)), 0.5 + x * 0.02]
  })
  await stroke(page, samples)
  await pinch(page, 10, 640)
  const result = await page.evaluate(() => {
    const gl = document.querySelector<HTMLCanvasElement>('#board')!.getContext('webgl2')!
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null)
    const w = 1600,
      h = 240,
      data = new Uint8Array(w * h * 4)
    gl.readPixels(224, gl.drawingBufferHeight - 460 * 2, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data)
    const centres = [],
      widths = []
    for (let x = 0; x < w; x++) {
      let total = 0,
        sum = 0
      for (let y = 0; y < h; y++) {
        const ink = Math.max(0, 250 - data[(y * w + x) * 4])
        total += ink
        sum += ink * (460 - (y + 0.5) / 2)
      }
      if (!total) throw Error('Missing ink at ' + x)
      centres.push(sum / total)
      widths.push(total / (2 * 146))
    }
    const jump = (a: number[]) => Math.max(...a.slice(1).map((v, i) => Math.abs(v - a[i])))
    return {
      rise: centres[0] - centres[800],
      centreStep: jump(centres),
      widthStep: jump(widths),
      growth: widths[w - 1] - widths[0],
    }
  })
  expect(result.rise).toBeGreaterThan(30)
  expect(result.centreStep).toBeLessThan(0.25)
  expect(result.widthStep).toBeLessThan(0.3)
  expect(result.growth).toBeGreaterThan(3)
})

test('dragging either endpoint changes a vector arrow and undo restores its direction', async ({
  page,
}) => {
  await page.locator('#shape').tap()
  await page.locator('[data-shape=arrow]').tap()
  await drag(page, 602, 384, 100, 140)
  await drag(page, 422, 384, -100, -140)
  const [shaft, old] = await pixels(page, [
    [607, 454],
    [592, 384],
  ])
  expect(shaft[0]).toBeLessThan(80)
  expect(old[0]).toBeGreaterThan(200)
  await page.locator('#undo').click()
  await page.locator('#undo').click()
  expect((await pixels(page, [[520, 384]]))[0][0]).toBeLessThan(80)
})

test('a failed local save rolls back deletes and visibly warns the user', async ({ page }) => {
  await page.locator('#note').click()
  await page.locator('#editor').fill('Still here')
  await page.locator('#editor').press('Control+Enter')
  expect(await saved(page)).toHaveLength(1)
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = function () {
      throw new DOMException('Storage full', 'QuotaExceededError')
    }
  })
  await page.locator('#edit').click()
  await page.locator('#editor').fill('Only in memory')
  await page.locator('#editor').press('Control+Enter')
  await expect(page.locator('#toast')).toContainText('Export before closing')
  await expect(page.locator('#storage')).toContainText('Not saved')
  expect((await saved(page))[0].text).toBe('Still here')
})

test('Pencil takes priority over touch, then a missed release leaves no joining line', async ({
  page,
}) => {
  await page.evaluate(() => {
    const el = document.querySelector('#board')!
    const send = (type: string, pointerType: string, x: number, buttons = 1) =>
      el.dispatchEvent(
        new PointerEvent('pointer' + type, {
          pointerId: pointerType === 'pen' ? 42 : 99,
          pointerType,
          clientX: x,
          clientY: 312,
          pressure: buttons ? 0.6 : 0,
          buttons,
        }),
      )
    send('down', 'touch', 130)
    send('move', 'touch', 160)
    send('move', 'pen', 250)
    send('move', 'pen', 350)
    send('up', 'touch', 170, 0)
    send('down', 'pen', 460)
    send('move', 'pen', 500)
    send('up', 'pen', 540, 0)
  })
  const colours = await pixels(page, [
    [155, 312],
    [280, 312],
    [400, 312],
    [495, 312],
  ])
  expect(colours.map((p) => p[0] < 100)).toEqual([false, true, false, true])
  expect(await saved(page)).toHaveLength(2)
  await pinch(page, 240, 480)
  await expect(page.locator('#actual')).toHaveText('200%')
})

test('an online launch ignores stale cached HTML and keeps local content', async ({ page }) => {
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await stroke(page, [
    [320, 400],
    [520, 400],
  ])
  expect(await saved(page)).toHaveLength(1)
  const version = await page.locator('#build').getAttribute('data-version')
  expect(version).toMatch(/^[a-f0-9]{16}$/)
  await page.evaluate(async (version) => {
    const cache = await caches.open('notebook-' + version)
    await cache.put(
      '/index.html',
      new Response('stale', { headers: { 'Content-Type': 'text/html' } }),
    )
  }, version)
  await page.goto('/latest?v=trial')
  await page.waitForSelector('body[data-ready]')
  await expect(page.locator('#build')).toHaveAttribute('data-version', version!)
  expect((await pixels(page, [[400, 400]]))[0][0]).toBeLessThan(80)
})

test('wheel, precise widths, favourites and custom palettes persist and recolour existing ink', async ({
  page,
}) => {
  const tap = async (sel: string) => page.locator(sel).tap()
  await tap('#colour')
  await expect(page.locator('#width')).toHaveAttribute('max', '100')
  const wheel = page.locator('#wheel')
  await wheel.tap({ position: { x: 150, y: 87 } })
  const colour = await page.locator('#hex').inputValue()
  expect(colour).toMatch(/^#[A-F0-9]{6}$/)
  expect(colour).not.toBe('#232725')
  await page.locator('#hex').fill('#A2383F')
  await page.locator('#size').fill('76.25')
  await page.locator('#size').press('Enter')
  await tap('#saveColour')
  await expect(page.locator('#collection option:checked')).toHaveText('Favourites')
  await tap('#newPalette')
  await page.locator('#paletteTitle').fill('My inks')
  await tap('#submitName')
  await page.locator('#hex').fill('#14AE61')
  await tap('#saveColour')
  await tap('#doneColour')
  await stroke(page, [
    [300, 300],
    [600, 300],
  ])
  expect((await pixels(page, [[500, 330]]))[0].slice(0, 3)).toEqual([20, 174, 97])
  await page.reload()
  await page.waitForSelector('body[data-ready]')
  await tap('#colour')
  await expect(page.locator('#size')).toHaveValue('76.25')
  await expect(page.locator('#collection option:checked')).toHaveText('My inks')
  await expect(page.locator('#swatches button')).toHaveCount(2)
  await tap('#doneColour')
  await tap('button[data-tool=select]')
  await page.touchscreen.tap(400, 300)
  await tap('#tint')
  await tap('#swatches button:first-child')
  expect((await pixels(page, [[500, 330]]))[0].slice(0, 3)).toEqual([162, 56, 63])
  await tap('#undo')
  expect((await pixels(page, [[500, 330]]))[0].slice(0, 3)).toEqual([20, 174, 97])
})

test('custom brushes shade the surface and drag tools commit individual editable figures', async ({
  page,
}) => {
  const tap = async (sel: string) => page.locator(sel).tap()
  await tap('#draw')
  await tap('[data-brush=soft]')
  await stroke(page, [
    [120, 260],
    [800, 260],
  ])
  const [middle, edge] = await pixels(page, [
    [515, 260],
    [515, 278],
  ])
  expect(edge[0]).toBeGreaterThan(middle[0] + 35)
  await tap('#draw')
  await tap('[data-brush=charcoal]')
  await stroke(page, [
    [120, 320],
    [810, 320],
  ])
  await tap('#draw')
  await tap('[data-fill=solid]')
  await tap('#snap')
  await tap('[data-draw=diamond]')
  await drag(page, 180, 380, 100, 60)
  await drag(page, 500, 500, -64, -80)
  await tap('#draw')
  await tap('[data-draw=line]')
  await drag(page, 600, 515, 150, -7)
  expect((await saved(page)).map((r) => r.kind)).toEqual([
    'ink',
    'ink',
    'diamond',
    'diamond',
    'line',
  ])
  await page.reload()
  await page.waitForSelector('body[data-ready]')
  const [centre, corner, shaft] = await pixels(page, [
    [230, 430],
    [183, 383],
    [701, 515],
  ])
  expect(centre[0]).toBeLessThan(75)
  expect(corner[0]).toBeGreaterThan(170)
  expect(shaft[0]).toBeLessThan(85)
})
