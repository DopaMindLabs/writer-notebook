import { test, expect } from '@playwright/test'
import { resolve } from 'node:path'

test('standalone module handles a scrolled canvas, snapshots and remounts without Notebook', async ({
  page,
}) => {
  const root = resolve('packages/drawing-engine')
  await page.route('**/engine/example.html', (r) =>
    r.fulfill({ path: resolve(root, 'example.html') }),
  )
  await page.route('**/engine/dist/index.js', (r) =>
    r.fulfill({ path: resolve(root, 'dist/index.js') }),
  )
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/engine/example.html')
  await page.selectOption('#tool', 'monoline')
  const box = (await page.locator('canvas').boundingBox())!
  await page.mouse.move(box.x + 30, box.y + 55)
  await page.mouse.down()
  await page.mouse.move(box.x + 250, box.y + 55, { steps: 10 })
  await page.mouse.up()
  await expect(page.locator('#undo')).toBeEnabled()
  await page.click('#undo')
  await expect(page.locator('#save')).toBeDisabled()
  await page.click('#redo')
  await expect(page.locator('#save')).toBeEnabled()

  const result = await page.evaluate(async () => {
    const entry = './dist/index.js'
    const { createDrawing }: typeof import('@dopamindlabs/drawing-engine') = await import(entry)
    const canvas = document.createElement('canvas')
    canvas.style.cssText =
      'width:368px; height:235px; margin:130px 0 90px 70px; transform:scale(.9)'
    document.body.append(canvas)
    canvas.scrollIntoView()
    const first = createDrawing(canvas, { paper: 'grid' })
    first.addStroke(
      [
        { x: 0, y: 0, p: 0.2 },
        { x: 20, y: 33, p: 0.8 },
      ],
      { tool: 'pencil' },
    )
    first.addFigure('box', { x: 50, y: 50 }, { x: 120, y: 120 }, { fill: 'solid' })
    first.zoomTo(2)
    const saved = first.snapshot()
    const png = await first.exportPNG()
    first.clear()
    first.dispose()

    const second = createDrawing(canvas, saved)
    const view = [second.camera.zoom, second.paper]
    second.setView({ x: 0, y: 0, zoom: 1 })
    const rect = canvas.getBoundingClientRect()
    for (const [type, x] of [
      ['pointerdown', 175],
      ['pointermove', 245],
      ['pointerup', 310],
    ] as const) {
      canvas.dispatchEvent(
        new PointerEvent(type, {
          pointerId: 7,
          pointerType: 'pen',
          button: 0,
          buttons: type === 'pointerup' ? 0 : 1,
          pressure: 0.5,
          clientX: rect.left + (x * rect.width) / canvas.clientWidth,
          clientY: rect.top + (77 * rect.height) / canvas.clientHeight,
        }),
      )
    }
    const summary = {
      view,
      old: first.board.all().length,
      items: second.board.all().length,
      hit: second.hitTest({ x: 235, y: 77 }).length,
      storage: localStorage.length,
      png: png.type,
    }
    second.dispose()
    return summary
  })
  expect(result).toEqual({
    view: [2, 'grid'],
    old: 0,
    items: 3,
    hit: 1,
    storage: 0,
    png: 'image/png',
  })
  expect(errors).toEqual([])
})
