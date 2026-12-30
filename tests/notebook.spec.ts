import { test, expect, type Page } from '@playwright/test'

async function inkAt(page: Page, x = 512, y = 240) {
  return page.evaluate(
    ([x, y]) => {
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
  const records = await page.evaluate(
    () =>
      new Promise<any[]>((resolve, reject) => {
        const req = indexedDB.open('writer-notebook')
        req.onsuccess = () => {
          const read = req.result.transaction('ink').objectStore('ink').getAll()
          read.onsuccess = () => resolve(read.result)
          read.onerror = () => reject(read.error)
        }
      }),
  )
  expect(records).toHaveLength(1)
  expect(records[0].points).toHaveLength(5)
  expect(records[0].points[0].p).toBeLessThan(0.2)
  expect(records[0].points[4].p).toBeGreaterThan(0.9)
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
