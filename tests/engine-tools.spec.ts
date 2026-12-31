import { test, expect } from '@playwright/test'
import { resolve } from 'node:path'

test('the public brush commands preserve the active tool and unsubscribe cleanly', async ({
  page,
}) => {
  await page.route('**/engine-tools.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><canvas width="300" height="180"></canvas>',
    }),
  )
  await page.route('**/drawing.js', (route) =>
    route.fulfill({ path: resolve('packages/drawing-engine/dist/index.js') }),
  )
  await page.goto('/engine-tools.html')
  const result = await page.evaluate(async () => {
    const entry = './drawing.js'
    const { createDrawing }: typeof import('@dopamindlabs/drawing-engine') = await import(entry)
    const drawing = createDrawing(document.querySelector('canvas')!)
    const changes: string[] = []
    const events: string[] = []
    drawing.subscribe((event) => events.push(event))
    const stop = drawing.on('toolChanged', (tool) => changes.push(tool.tool))
    drawing.setTool('marker', { pressure: false })
    drawing.setColour('#1a2b3c')
    drawing.setThickness(9)
    drawing.setOpacity(0.4)
    stop()
    drawing.setBrush({ width: 8 })
    const brush = drawing.tool
    const defaults = drawing.brush
    let invalid = false
    try {
      drawing.setThickness(0)
    } catch (error) {
      invalid = error instanceof RangeError
    }
    const width = drawing.brush.width
    drawing.dispose()
    return { changes, events, brush, defaults, invalid, width }
  })
  expect(result).toEqual({
    changes: ['marker', 'marker', 'marker', 'marker'],
    events: ['tool', 'tool', 'tool', 'tool', 'tool', 'dispose'],
    brush: { tool: 'marker', pressure: false, colour: '#1a2b3c', width: 8, opacity: 0.4 },
    defaults: { colour: '#1a2b3c', width: 8, opacity: 0.4 },
    invalid: true,
    width: 8,
  })
})
