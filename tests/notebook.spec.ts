import { test, expect, type Page } from '@playwright/test'

async function inkAt(page: Page, x = 512, y = 240) {
  return page.evaluate(
    ([x, y]) => {
      if (!document.body.dataset.ready) return false
      const canvas = document.querySelector<HTMLCanvasElement>('#paper')!
      return canvas.getContext('2d')!.getImageData(x, y, 1, 1).data[0] < 150
    },
    [x, y],
  )
}
async function line(page: Page) {
  await page.mouse.move(220, 240)
  await page.mouse.down()
  await page.mouse.move(700, 240, { steps: 10 })
  await page.mouse.up()
  await expect.poll(() => inkAt(page)).toBe(true)
}
test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.waitForSelector('body[data-ready]')
})
test('write at once, erase across tiles, undo and recover from local storage', async ({ page }) => {
  await line(page)
  await page.getByRole('button', { name: 'Stroke eraser' }).tap()
  await page.mouse.click(512, 240)
  await expect.poll(() => inkAt(page)).toBe(false)
  await page.locator('#undo').tap()
  await expect.poll(() => inkAt(page)).toBe(true)
  await page.reload()
  await expect.poll(() => inkAt(page)).toBe(true)
  await page.locator('#more').tap()
  await page.locator('#clear').tap()
  await page.locator('#clear').tap()
  await expect.poll(() => inkAt(page)).toBe(false)
  await page.locator('#undo').tap()
  await expect.poll(() => inkAt(page)).toBe(true)
})
async function savedInk(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ points: { x: number; p: number }[] }[]>((resolve, reject) => {
        const req = indexedDB.open('writer-notebook')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const read = req.result.transaction('ink').objectStore('ink').getAll()
          read.onsuccess = () => resolve(read.result)
          read.onerror = () => reject(read.error)
          req.result.close()
        }
      }),
  )
}

test('coalesced pressure and a resting palm produce a single variable-width stroke', async ({
  page,
}) => {
  await page.evaluate(() => {
    const canvas = document.querySelector('#ink')!
    const pointer = (type: string, x: number, pressure: number) =>
      new PointerEvent(type, {
        clientX: x,
        clientY: 240,
        pointerType: 'pen',
        pressure,
        pointerId: 10,
        bubbles: true,
        cancelable: true,
      })
    canvas.dispatchEvent(pointer('pointerdown', 180, 0.1))
    canvas.dispatchEvent(
      new PointerEvent('pointerdown', {
        pointerId: 5,
        pointerType: 'touch',
        clientX: 240,
        clientY: 580,
      }),
    )
    const sample = pointer('pointermove', 730, 1)
    Object.defineProperty(sample, 'getCoalescedEvents', {
      value: () => [
        pointer('pointermove', 260, 0.1),
        pointer('pointermove', 365, 1),
        pointer('pointermove', 502, 1),
      ],
    })
    canvas.dispatchEvent(sample)
    canvas.dispatchEvent(pointer('pointerup', 730, 0))
    canvas.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', pointerId: 5 }))
  })
  await expect.poll(() => inkAt(page)).toBe(true)
  await expect(page.locator('#pen-only')).toBeChecked()
  const records = await savedInk(page)
  expect(records).toHaveLength(1)
  expect(records[0].points).toHaveLength(5)
  expect(records[0].points[0].p).toBeLessThan(0.2)
  expect(records[0].points[4].p).toBeGreaterThan(0.9)
})

test('saved ink ignores repeated history but keeps a real reversal and the next tap', async ({
  page,
}) => {
  await page.evaluate(() => {
    const canvas = document.querySelector('#ink')!
    const pen = (type: string, time: number, x: number, pressed = type !== 'up') => {
      const e = new PointerEvent('pointer' + type, {
        pointerId: 7,
        pointerType: 'pen',
        clientX: x,
        clientY: 240,
        buttons: pressed ? 1 : 0,
        pressure: pressed ? 0.6 : 0,
      })
      Object.defineProperty(e, 'timeStamp', { value: time })
      return e
    }
    const move = (parent: PointerEvent, ...batch: PointerEvent[]) => {
      Object.defineProperty(parent, 'getCoalescedEvents', { value: () => batch })
      canvas.dispatchEvent(parent)
    }
    const point = (t: number) => pen('move', t, 200 + t * 30)
    canvas.dispatchEvent(pen('down', 0, 200))
    move(point(3), point(1), point(2), point(3))
    move(pen('move', 5, 290), point(2), point(4), point(3), point(5))
    move(point(3), point(2), point(3))
    move(pen('move', 7, 290), point(5), pen('move', 6, 320), pen('move', 7, 290))
    canvas.dispatchEvent(pen('up', 8, 280))
    // Missing down. The only batched sample was hover before contact.
    move(pen('move', 10, 500), pen('move', 9, 420, false))
    canvas.dispatchEvent(pen('up', 11, 500))
  })
  const strokes = await savedInk(page)
  expect(strokes.map((s) => s.points.map((p) => p.x))).toEqual([
    [200, 230, 260, 290, 320, 350, 320, 290, 280],
    [500],
  ])
  await page.reload()
  // The quadratic through the turn has control x=350, endpoints x=335
  // and a tip at x=342.5. Check the ink just inside the tip.
  await expect.poll(() => inkAt(page, 341)).toBe(true)
  expect(await inkAt(page, 420)).toBe(false)
  expect(await inkAt(page, 500)).toBe(true)
})
for (const menuOpen of [false, true]) {
  const start = menuOpen ? 'with settings open' : 'on the page'
  test(`touch pinch ${start} navigates without a finger mark`, async ({ page }) => {
    if (menuOpen) await page.locator('#more').tap()
    await page.evaluate(() => {
      const emit = (type: string, id: number, x: number) =>
        document.querySelector('#ink')!.dispatchEvent(
          new PointerEvent('pointer' + type, {
            pointerType: 'touch',
            pointerId: id,
            clientX: x,
            clientY: 520,
          }),
        )
      emit('down', 1, 250)
      emit('down', 2, 350)
      emit('move', 2, 450)
      emit('up', 2, 450)
      emit('up', 1, 250)
    })
    await expect(page.locator('#menu')).toBeHidden()
    await page.locator('#more').tap()
    await expect(page.locator('#zoom')).toHaveText('200%')
    await expect(page.locator('#undo')).toBeDisabled()
  })
}
test('a pinch immediately after pen-up works even with broad finger contacts', async ({ page }) => {
  const view = await page.evaluate(() => {
    const canvas = document.querySelector('#ink')!
    function send(type: string, id: number, x: number) {
      canvas.dispatchEvent(
        new PointerEvent('pointer' + type, {
          pointerId: id,
          pointerType: id === 1 ? 'pen' : 'touch',
          clientX: x,
          clientY: 240,
          width: id === 1 ? 2 : 68,
        }),
      )
    }
    send('down', 1, 400)
    send('up', 1, 400)
    send('down', 2, 300)
    send('down', 3, 500)
    send('move', 2, 350)
    send('move', 3, 450)
    send('up', 3, 450)
    send('up', 2, 350)
    return JSON.parse(localStorage.getItem('notebook-v1')!).camera
  })
  expect(view).toEqual({ x: -400, y: -240, zoom: 0.5 })
  await expect(page.locator('#pen-only')).toBeChecked()
  await expect(page.locator('#zoom')).toHaveText('50%')
  await page.locator('#undo').tap()
  await expect(page.locator('#undo')).toBeDisabled()
})
test('touch lists keep zooming after pointer cancellation and restore provisional erasures', async ({
  page,
}) => {
  await line(page)
  await page.getByRole('button', { name: 'Stroke eraser' }).tap()
  const result = await page.evaluate(() => {
    const canvas = document.querySelector('#ink')!
    const finger = (identifier: number, clientX: number, clientY: number) => ({
      identifier,
      clientX,
      clientY,
      touchType: 'direct',
    })
    // TouchEvent constructors vary across WebKit versions. Replay the lists
    // delivered to the canvas with IDs independent of the pointer stream.
    function touch(type: string, ...contacts: ReturnType<typeof finger>[]) {
      const event = new Event('touch' + type, { cancelable: true })
      Object.assign(event, { touches: contacts, targetTouches: contacts })
      canvas.dispatchEvent(event)
      return event.defaultPrevented
    }
    const first = { pointerId: 71, pointerType: 'touch', clientX: 350, clientY: 240 }
    canvas.dispatchEvent(new PointerEvent('pointerdown', first))
    touch('start', finger(1, 350, 240))
    const start = touch('start', finger(1, 350, 240), finger(2, 450, 240))
    canvas.dispatchEvent(new PointerEvent('pointercancel', first))
    const move = touch('move', finger(2, 530, 250), finger(1, 330, 250))
    touch('end', finger(1, 330, 250))
    touch('move', finger(1, 350, 260))
    touch('cancel')
    return { start, move, view: JSON.parse(localStorage.getItem('notebook-v1')!).camera }
  })
  expect(result).toEqual({ start: true, move: true, view: { x: 175, y: 110, zoom: 2 } })
  await expect(page.locator('#zoom-hint')).toHaveText('200%')
  await expect.poll(() => inkAt(page, 450, 260)).toBe(true)
  await expect(page.locator('#zoom-hint')).toBeHidden()
  await page.reload()
  await expect.poll(() => inkAt(page, 450, 260)).toBe(true)
  await page.mouse.click(450, 260)
  await expect(page.locator('#undo')).toBeEnabled()
})
test('toolbar fits a phone, hides, restores and exports a PNG', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 745 })
  const box = await page.locator('#dock').boundingBox()
  expect(box!.x).toBeGreaterThan(0)
  expect(box!.x + box!.width).toBeLessThan(375)
  await page.locator('#fold').tap()
  await expect(page.locator('#tools')).not.toBeVisible()
  await page.mouse.click(200, 280)
  await expect.poll(() => inkAt(page, 200, 280)).toBe(true)
  await page.locator('#fold').tap()
  await page.locator('#more').tap()
  const download = page.waitForEvent('download')
  await page.locator('#export').tap()
  expect((await download).suggestedFilename()).toMatch(/Notebook-.*png$/)
})
test('warm offline launch keeps handwriting and never loads benchmark files', async ({
  page,
  context,
}) => {
  await line(page)
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, {
    timeout: 6000,
  })
  await context.setOffline(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect.poll(() => inkAt(page)).toBe(true)
  expect(
    await page.evaluate(() =>
      performance.getEntriesByType('resource').some((r) => r.name.includes('benchmark')),
    ),
  ).toBe(false)
})

test('successive pen strokes appear immediately and predicted ink never persists', async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const frame = () => new Promise(requestAnimationFrame)
    await frame()
    await frame()
    const canvas = document.querySelector<HTMLCanvasElement>('#ink')!
    const live = canvas.getContext('2d')!
    const paper = document.querySelector<HTMLCanvasElement>('#paper')!.getContext('2d')!
    let repaints = 0
    const original = paper.fillRect.bind(paper)
    paper.fillRect = (x, y, w, h) => {
      if (w === paper.canvas.width && h === paper.canvas.height) repaints++
      original(x, y, w, h)
    }
    const pen = (type: string, x: number, y: number) =>
      new PointerEvent('pointer' + type, {
        pointerType: 'pen',
        pointerId: 11,
        clientX: x,
        clientY: y,
        pressure: 0.5,
      })
    const isLive = (x: number) => live.getImageData(x, 240, 1, 1).data[3] > 100
    const isWritten = (x: number, y: number) => paper.getImageData(x, y, 1, 1).data[0] < 150
    canvas.dispatchEvent(pen('down', 225, 240))
    const move = pen('move', 280, 240)
    const prediction = pen('move', 310, 240)
    Object.defineProperty(move, 'getPredictedEvents', { value: () => [prediction] })
    canvas.dispatchEvent(move)
    const during = [isLive(250), isLive(283), isLive(295)]
    canvas.dispatchEvent(pen('up', 280, 240))
    canvas.dispatchEvent(pen('down', 245, 270))
    canvas.dispatchEvent(pen('up', 320, 270))
    const after = [isWritten(250, 240), isWritten(283, 240), isLive(283), isWritten(297, 270)]
    await frame()
    return { during, after, repaints }
  })
  expect(result).toEqual({
    during: [true, true, false],
    after: [true, false, false, true],
    repaints: 0,
  })
  await page.reload()
  await expect.poll(() => inkAt(page, 250, 240)).toBe(true)
  expect(await inkAt(page, 283, 240)).toBe(false)
  expect(await inkAt(page, 297, 270)).toBe(true)
})

test('a looping highlighter stays translucent across chunks, cached tiles and undo', async ({
  page,
}) => {
  await line(page)
  await page.reload()
  await expect.poll(() => inkAt(page)).toBe(true)
  await page.getByRole('button', { name: 'Highlighter' }).tap()
  const alpha = await page.evaluate(() => {
    const ink = document.querySelector<HTMLCanvasElement>('#ink')!
    const send = (type: string, x: number) =>
      ink.dispatchEvent(
        new PointerEvent('pointer' + type, {
          pointerType: 'pen',
          pointerId: 17,
          clientX: x,
          clientY: 304,
          pressure: 0.5,
        }),
      )
    send('down', 412)
    for (let i = 1; i <= 160; i++) send('move', 612 - Math.abs(80 - i) * 2.5)
    const a = ink.getContext('2d')!.getImageData(512, 304, 1, 1).data[3]
    send('up', 412)
    return a
  })
  expect(alpha).toBeGreaterThan(95)
  expect(alpha).toBeLessThan(110)
  const blue = (x: number) =>
    page.evaluate(
      (x) =>
        document
          .querySelector<HTMLCanvasElement>('#paper')!
          .getContext('2d')!
          .getImageData(x, 304, 1, 1).data[2],
      x,
    )
  const initial = await blue(512)
  expect(initial).toBeGreaterThan(145)
  expect(initial).toBeLessThan(165)
  await page
    .locator('#ink')
    .evaluate((canvas) => canvas.dispatchEvent(new WheelEvent('wheel', { deltaX: 60 })))
  await expect.poll(() => blue(385)).toBe(initial)
  await expect.poll(() => blue(451)).toBe(initial)
  await expect.poll(() => blue(452)).toBe(initial)
  await page.locator('#undo').tap()
  await expect.poll(() => blue(451)).toBeGreaterThan(220)
  await page.locator('#redo').tap()
  await expect.poll(() => blue(451)).toBe(initial)
})

test('online launches bypass stale offline HTML and keep the writing', async ({ page }) => {
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await line(page)
  await page.locator('#more').tap()
  await expect(page.locator('#status')).toHaveText('Saved on this device')
  const build = await page.locator('#build').getAttribute('data-version')
  expect(build).toMatch(/^[a-f0-9]{16}$/)
  await expect(page.locator('#build')).toHaveText('Build ' + build!.slice(0, 8))
  // Deliberately stale shell in this isolated test profile. The release on
  // the server must win, including on the very first controlled navigation.
  await page.evaluate(async (version) => {
    const cache = await caches.open('notebook-' + version)
    await cache.put(
      '/index.html',
      new Response('stale', { headers: { 'Content-Type': 'text/html' } }),
    )
  }, build)
  await Promise.all([page.waitForEvent('load'), page.locator('#reload').tap()])
  await expect(page.locator('#menu')).toBeHidden()
  await expect.poll(() => inkAt(page)).toBe(true)
  await expect(page.locator('#build')).toHaveAttribute('data-version', build!)
  await page.goto('/latest')
  await expect.poll(() => inkAt(page)).toBe(true)
})

test.describe('high density pen input', () => {
  test.use({ deviceScaleFactor: 2 })
  test('the tip follows the pen across boundaries and one undo removes the whole stroke', async ({
    page,
  }) => {
    const check = await page.evaluate(() => {
      const input = document.querySelector<HTMLCanvasElement>('#ink')!
      const tip = document.querySelector<HTMLCanvasElement>('#tip')!
      const paper = document.querySelector<HTMLCanvasElement>('#paper')!
      const send = (type: string, x: number) =>
        input.dispatchEvent(
          new PointerEvent('pointer' + type, {
            pointerId: 31,
            pointerType: 'pen',
            clientX: x,
            clientY: 300,
            pressure: 0.6,
          }),
        )
      const at = (canvas: HTMLCanvasElement, x: number) => {
        const rect = canvas.getBoundingClientRect()
        return canvas
          .getContext('2d')!
          .getImageData((x - rect.left) * 2, (300 - rect.top) * 2, 1, 1).data
      }
      send('down', 210)
      const first = at(tip, 210)[3]
      for (let x = 212; x <= 710; x += 2) send('move', x)
      const moving = [at(paper, 350)[0], at(tip, 709)[3]]
      // Exceed the small preview and switch back to it without a ghost.
      send('move', 100)
      const wide = at(input, 450)[3]
      for (let x = 102; x <= 220; x += 2) send('move', x)
      const small = [at(input, 450)[3], at(tip, 219)[3]]
      send('up', 220)
      return { first, moving, wide, small, cleared: at(tip, 219)[3] }
    })
    expect(check.first).toBeGreaterThan(180)
    expect(check.moving[0]).toBeLessThan(150)
    expect(check.moving[1]).toBeGreaterThan(180)
    expect(check.wide).toBeGreaterThan(180)
    expect(check.small[0]).toBe(0)
    expect(check.small[1]).toBeGreaterThan(180)
    expect(check.cleared).toBe(0)
    await page.locator('#undo').tap()
    await expect.poll(() => inkAt(page, 700, 600)).toBe(false)
    await expect(page.locator('#undo')).toBeDisabled()
    await page.locator('#redo').tap()
    await expect.poll(() => inkAt(page, 700, 600)).toBe(true)
    await page.locator('#more').tap()
    await expect(page.locator('#status')).toHaveText('Saved on this device')
    await page.reload()
    await expect.poll(() => inkAt(page, 700, 600)).toBe(true)
  })
})

test('pen only: a missing release never blocks or joins subsequent contacts', async ({ page }) => {
  await page.evaluate(() => {
    const canvas = document.querySelector('#ink')!
    function pen(type: string, id: number, x: number, pressed = true) {
      canvas.dispatchEvent(new PointerEvent(type, {
        pointerType: 'pen', pointerId: id, clientX: x, clientY: 240,
        buttons: pressed ? 1 : 0, pressure: pressed ? 0.65 : 0,
      }))
    }
    pen('pointerdown', 10, 170)
    pen('pointermove', 10, 220)
    // Neither up nor lost capture arrives before the next down.
    pen('pointerdown', 11, 330)
    pen('pointermove', 11, 380)
    pen('lostpointercapture', 10, 220, false)
    // A browser can also reuse the same ID for the next stroke.
    pen('pointerdown', 11, 490)
    pen('pointerup', 11, 540, false)
    for (let i = 0; i < 12; i++) {
      pen('pointerdown', 11, 625 + i * 18)
      pen('pointerup', 11, 625 + i * 18, false)
    }
  })
  for (const x of [190, 350, 515, 625, 823]) expect(await inkAt(page, x)).toBe(true)
  for (const x of [275, 430, 610]) expect(await inkAt(page, x)).toBe(false)
  await page.reload()
  await expect.poll(() => inkAt(page, 350)).toBe(true)
  expect(await inkAt(page, 430)).toBe(false)
})

test('pen only: recover a pressed move without a down and ignore hover', async ({ page }) => {
  await page.evaluate(() => {
    const canvas = document.querySelector('#ink')!
    const pointer = (type: string, x: number, pressure: number, buttons = 0) =>
      new PointerEvent('pointer' + type, {
        pointerType: 'pen', pointerId: 55, clientX: x, clientY: 240, pressure, buttons,
      })
    canvas.dispatchEvent(pointer('move', 160, 0))
    const batch = pointer('move', 365, 0.7, 1)
    Object.defineProperty(batch, 'getCoalescedEvents', {
      value: () => [pointer('move', 180, 0), pointer('move', 270, 0.6, 1)],
    })
    canvas.dispatchEvent(batch)
    canvas.dispatchEvent(pointer('up', 370, 0))
    canvas.dispatchEvent(pointer('down', 420, 0.6, 1))
    canvas.dispatchEvent(pointer('move', 450, 0.7, 1))
    // Hover resumes without an up. No line may extend towards the next word.
    canvas.dispatchEvent(pointer('move', 630, 0))
    canvas.dispatchEvent(pointer('down', 710, 0.7, 1))
    canvas.dispatchEvent(pointer('up', 760, 0))
  })
  for (const x of [302, 354, 438, 740]) expect(await inkAt(page, x)).toBe(true)
  for (const x of [160, 230, 550, 630]) expect(await inkAt(page, x)).toBe(false)
  await page.locator('#undo').tap()
  await expect.poll(() => inkAt(page, 740)).toBe(false)
  expect(await inkAt(page, 438)).toBe(true)
})

test('capture failure does not discard the first sample', async ({ page }) => {
  const errors: Error[] = []
  page.on('pageerror', (error) => errors.push(error))
  await page.evaluate(() => {
    document.querySelector('#ink')!.setPointerCapture = () => {
      throw new DOMException('Pointer no longer active', 'NotFoundError')
    }
  })
  await page.mouse.move(260, 240)
  await page.mouse.down()
  await page.mouse.move(400, 240, { steps: 4 })
  await page.mouse.up()
  expect(errors).toHaveLength(0)
  expect(await inkAt(page, 280)).toBe(true)
})

test('quick strokes keep the canvas touch sequence out of native tap gestures', async ({ page }) => {
  const prevented = await page.evaluate(() => {
    const canvas = document.querySelector('#ink')!
    const results: boolean[] = []
    function touch(type: string, x: number) {
      const t = { identifier: 61, clientX: x, clientY: 240, touchType: 'stylus' }
      const list = type === 'end' ? [] : [t]
      const e = new Event('touch' + type, { cancelable: true, bubbles: true })
      Object.assign(e, { targetTouches: list, touches: list, changedTouches: [t] })
      canvas.dispatchEvent(e)
      results.push(e.defaultPrevented)
    }
    function pen(type: string, x: number) {
      canvas.dispatchEvent(new PointerEvent('pointer' + type, {
        pointerId: 7, pointerType: 'pen', clientX: x, clientY: 240,
        buttons: type === 'up' ? 0 : 1, pressure: type === 'up' ? 0 : 0.6,
      }))
    }
    for (const x of [300, 322, 344]) {
      pen('down', x)
      touch('start', x)
      pen('move', x + 7)
      touch('move', x + 7)
      pen('up', x + 10)
      touch('end', x + 10)
    }
    return results
  })
  expect(prevented).toEqual(Array(9).fill(true))
  for (const x of [304, 326, 348]) expect(await inkAt(page, x)).toBe(true)
  for (const x of [316, 338]) expect(await inkAt(page, x)).toBe(false)
  await page.locator('#undo').tap()
  await expect.poll(() => inkAt(page, 348)).toBe(false)
  expect(await inkAt(page, 326)).toBe(true)
})
