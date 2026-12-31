import { test, expect } from '@playwright/test'

test('four controls edit an SVG without accessing a graphics context or browser storage', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => {
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      value() {
        throw Error('Graphics contexts unavailable')
      },
    })
  })
  await page.goto('/controls/')
  const tools = page.locator('#tools')
  const wheel = page.locator('#wheelHost')
  const palettes = page.locator('#paletteHost')
  await expect(tools.locator('[part=toolbar]')).toBeVisible()
  await expect(tools.locator('#wheel')).toHaveCount(0)
  await expect(page.locator('canvas')).toHaveCount(0)
  await tools.locator('[data-tool=underline]').tap()
  await wheel.locator('#hex').fill('#A2383F')
  await palettes.locator('#newPalette').click()
  await palettes.locator('#paletteTitle').fill('Evening')
  await palettes.locator('#submitName').click()
  await page.getByRole('button', { name: 'Night' }).tap()
  await expect(tools.locator('[part=toolbar]')).toHaveCSS('background-color', 'rgb(39, 45, 64)')
  await expect(wheel.locator('[part=colour-wheel]')).toHaveCSS(
    'background-color',
    'rgb(39, 45, 64)',
  )
  await expect(palettes.locator('[part=palette-manager]')).toHaveCSS(
    'background-color',
    'rgb(39, 45, 64)',
  )
  await expect(wheel.locator('#hex')).toHaveValue('#A2383F')
  await page.getByRole('button', { name: 'Clay' }).click()
  await expect(palettes.locator('[part=swatch-dot]')).toHaveCSS('border-radius', '4px')
  await expect(palettes.locator('#swatches button')).toHaveCount(1)
  await expect(tools.locator('[data-tool=underline]')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#art #underline')).toHaveAttribute('stroke', '#a2383f')
  await tools.locator('[data-tool=background]').click()
  await expect(wheel.locator('#width')).toBeHidden()
  await palettes.locator('#swatches button').click()
  await expect(page.locator('#art #background')).toHaveAttribute('fill', '#a2383f')
  await page.locator('#zoomHost #in').tap()
  await expect(page.locator('#zoomHost #actual')).toHaveText('141%')
  await palettes.locator('#editPalette').click()
  await palettes.locator('#renamePalette').click()
  await palettes.locator('#paletteTitle').fill('Dawn')
  await palettes.locator('#submitName').click()
  await expect(palettes.locator('option:checked')).toHaveText('Dawn')
  await palettes.locator('#editPalette').click()
  await palettes.locator('#deletePalette').click()
  await palettes.locator('#deletePalette').click()
  await expect(palettes.locator('option:checked')).toHaveText('Favourites')
  await page.locator('#reset').click()
  await expect(page.locator('#art #background')).toHaveAttribute('fill', '#fbfaf5')
  await expect(page.locator('#zoomHost #actual')).toHaveText('100%')
  await page.setViewportSize({ width: 375, height: 720 })
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(375)
  expect(await page.evaluate(() => localStorage.length)).toBe(0)
  expect(errors).toEqual([])
})

test('a single wheel loads without the application or sibling controls', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (req) => requests.push(new URL(req.url()).pathname))
  await page.route('**/host.html', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><main></main>' }),
  )
  await page.goto('/host.html')
  const result = await page.evaluate(async () => {
    const entry = '/controls/dist/colour-wheel.js'
    const { createColourWheel }: typeof import('@dopamindlabs/drawing-controls/colour-wheel') =
      await import(entry)
    let calls = 0
    const wheel = createColourWheel({
      colour: '#123',
      onChange() {
        calls++
      },
    })
    const host = wheel.mount(document.querySelector('main')!)
    const el = host.shadowRoot!
    wheel.setColour('#acb')
    const before = [
      wheel.value.colour,
      calls,
      el.querySelector<HTMLElement>('#thickness')!.hidden,
      el.querySelector<HTMLElement>('#opacityRail')!.hidden,
    ]
    el.querySelector('#wheel')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    wheel.unmount()
    const remount = wheel.mount(document.body)
    const after = [
      calls,
      remount.shadowRoot!.querySelector<HTMLInputElement>('#hex')!.value ===
        wheel.value.colour.toUpperCase(),
    ]
    wheel.dispose()
    return { before, after, count: document.querySelectorAll('[data-drawing-ui]').length }
  })
  expect(result).toEqual({ before: ['#aaccbb', 0, true, true], after: [1, true], count: 0 })
  expect(requests.some((p) => /toolbar|palettes|zoom|drawing-engine|\/assets\//.test(p))).toBe(
    false,
  )
})

test('custom toolbar actions, icons, skins and lifetime stay local to each instance', async ({
  page,
}) => {
  await page.route('**/host.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html>
 <style>button{display:none!important} #a {--drawing-accent:rgb(110, 30, 60)} #a [data-drawing-ui]::part(tool-crop){border-radius:1px}</style>
 <section id="a"><span>Keep me</span></section><section id="b"></section>`,
    }),
  )
  await page.goto('/host.html')
  const result = await page.evaluate(async () => {
    const entry = '/controls/dist/toolbar.js'
    const { createToolbar }: typeof import('@dopamindlabs/drawing-controls/toolbar') = await import(
      entry
    )
    const get = (id: string) => document.getElementById(id)!
    const calls: string[] = []
    const a = createToolbar({
      orientation: 'vertical',
      active: 'crop',
      tools: [
        'crop',
        'mask',
        {
          id: 'share',
          label: 'Share',
          action() {
            calls.push('sent')
          },
        },
      ],
      icon(id) {
        if (id === 'crop') {
          const e = document.createElement('span')
          e.textContent = '✎'
          return e
        }
      },
      onSelect: (id) => calls.push(id),
    })
    const b = createToolbar({ tools: ['crop'], active: 'crop', theme: { accent: '#1122aa' } })
    const root = a.mount(get('a')).shadowRoot!
    const other = b.mount(get('b')).shadowRoot!
    const crop = root.querySelector<HTMLButtonElement>('#crop')!
    const style = getComputedStyle(crop)
    const look = [
      crop.textContent,
      style.color,
      style.borderRadius,
      crop.getBoundingClientRect().width > 0,
      root.querySelectorAll('button').length,
    ]
    const secondColour = getComputedStyle(other.querySelector('#crop')!).color
    const stop = a.subscribe((id) => calls.push('saw ' + id))
    a.setDisabled('mask', true)
    a.activate('mask')
    a.setDisabled('mask', false)
    crop.focus()
    crop.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    const focused = root.activeElement?.id
    root.querySelector<HTMLButtonElement>('#mask')!.click()
    stop()
    a.activate('share')
    a.unmount()
    const selected = a.mount(get('a')).shadowRoot!.querySelector('[aria-pressed=true]')?.id
    a.dispose()
    return {
      look,
      secondColour,
      calls,
      focused,
      selected,
      other: b.active,
      host: get('a').textContent,
    }
  })
  expect(result).toEqual({
    look: ['✎', 'rgb(110, 30, 60)', '1px', true, 3],
    secondColour: 'rgb(17, 34, 170)',
    calls: ['mask', 'saw mask', 'sent'],
    focused: 'mask',
    selected: 'mask',
    other: 'crop',
    host: 'Keep me',
  })
})
