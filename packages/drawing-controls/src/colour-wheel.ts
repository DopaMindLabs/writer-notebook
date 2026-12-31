import { createElement, Check, Sun, Blend } from 'lucide'
import { hex, hsv, normalise } from './colour.js'
import { controlView, lookup, makeIcons, type ControlOptions } from './dom.js'
import css from './wheel.css?inline'
import markup from './wheel.html?raw'

export type ColourValue = { colour: string; opacity: number; width: number }
export interface WheelSettings {
  label?: string
  showColour?: boolean
  showOpacity?: boolean
  showWidth?: boolean
  min?: number
  max?: number
  step?: number
}
export interface ColourWheelOptions extends ControlOptions, WheelSettings, Partial<ColourValue> {
  onChange?: (value: ColourValue) => void
  onApply?: (value: ColourValue) => void
}

function bindWheel(root: HTMLElement, change: (value: ColourValue) => void, finish?: () => void) {
  root.innerHTML = markup
  const { el, btn, field } = lookup(root)
  const tree = root.getRootNode() as ShadowRoot
  const wheel = el('wheel'),
    cursor = el('reticle'),
    input = field('hex')
  const brightness = field('brightness'),
    opacity = field('opacity'),
    slider = field('width')
  let brush: ColourValue,
    colour = hsv('#000000')
  let pointer: number | undefined,
    adjustedLight = false
  function render() {
    const value = brush.colour,
      angle = (colour.h * Math.PI) / 180
    if (tree.activeElement !== input) input.value = value.toUpperCase()
    el('sample').style.backgroundColor = value
    cursor.style.backgroundColor = value
    cursor.style.left = 50 + 50 * colour.s * Math.cos(angle) + '%'
    cursor.style.top = 50 + 50 * colour.s * Math.sin(angle) + '%'

    wheel.setAttribute('aria-valuenow', String(Math.round(colour.h)))
    wheel.setAttribute(
      'aria-valuetext',
      Math.round(colour.h) + '° hue, ' + Math.round(colour.s * 100) + '% saturation',
    )
    brightness.style.setProperty('--tone', hex({ ...colour, v: 1 }))
    brightness.value = String(Math.round(colour.v * 100))
    opacity.style.setProperty('--tone', value)
    opacity.value = String(Math.round(brush.opacity * 100))
    el('light').textContent = brightness.value + '%'
    el('alpha').textContent = opacity.value + '%'
    slider.value = String(brush.width)
    if (tree.activeElement !== field('size')) field('size').value = String(brush.width)
    const sample = el('preview').firstElementChild as HTMLElement
    sample.style.backgroundColor = value
    sample.style.height = Math.min(brush.width, 24) + 'px'
    sample.style.opacity = String(brush.opacity)
  }
  function update() {
    brush.colour = hex(colour)
    render()
    change({ ...brush })
  }
  function setValue(value: string) {
    colour = hsv(value)
    update()
  }
  function point(e: PointerEvent) {
    const r = wheel.getBoundingClientRect()
    const x = (2 * (e.clientX - r.left)) / r.width - 1,
      y = (2 * (e.clientY - r.top)) / r.height - 1
    colour.h = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
    colour.s = Math.min(1, Math.hypot(x, y))
    if (!adjustedLight && colour.v < 0.16) colour.v = 0.92
    update()
  }
  wheel.onpointerdown = (e) => {
    if (pointer !== undefined || e.button !== 0) return
    e.preventDefault()
    input.blur()
    pointer = e.pointerId
    if (e.isTrusted)
      try {
        wheel.setPointerCapture(pointer)
      } catch {
        pointer = undefined
      }
    point(e)
  }
  wheel.onpointermove = (e) => {
    if (pointer === e.pointerId) point(e)
  }
  wheel.onpointerup =
    wheel.onpointercancel =
    wheel.onlostpointercapture =
      (e) => {
        if (pointer === e.pointerId) pointer = undefined
      }
  wheel.onkeydown = (e) => {
    const step = e.shiftKey ? 10 : 1
    switch (e.key) {
      case 'ArrowLeft':
        colour.h = (colour.h + 360 - step) % 360
        break
      case 'ArrowRight':
        colour.h = (colour.h + step) % 360
        break
      case 'ArrowUp':
        colour.s = Math.min(1, colour.s + step / 100)
        break
      case 'ArrowDown':
        colour.s = Math.max(0, colour.s - step / 100)
        break
      default:
        return
    }
    e.preventDefault()
    e.stopPropagation()
    update()
  }
  input.onfocus = () => input.select()
  input.oninput = () => {
    const value = normalise(input.value)
    if (value && input.value.replace('#', '').length === 6) setValue(value)
  }
  input.onblur = () => {
    const value = normalise(input.value)
    if (value) setValue(value)
    input.value = brush.colour.toUpperCase()
  }
  input.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      input.blur()
    }
  }
  brightness.oninput = () => {
    adjustedLight = true
    colour.v = brightness.valueAsNumber / 100
    update()
  }
  opacity.oninput = () => {
    brush.opacity = opacity.valueAsNumber / 100
    update()
  }
  slider.oninput = () => {
    brush.width = slider.valueAsNumber
    update()
  }
  const size = field('size')
  const setSize = () => {
    if (Number.isFinite(size.valueAsNumber)) {
      slider.value = size.value
      brush.width = slider.valueAsNumber
      update()
    }
    size.value = String(brush.width)
  }
  size.onblur = setSize
  size.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      size.blur()
    }
  }

  btn('doneColour').hidden = !finish
  if (finish) btn('doneColour').onclick = finish
  return (value: ColourValue, settings: Required<WheelSettings>) => {
    adjustedLight = false
    brush = { ...value }
    colour = hsv(brush.colour)
    el('brush').textContent = settings.label
    el('hexLabel').hidden = !settings.showColour
    root.querySelector<HTMLElement>('.mixer')!.hidden = !settings.showColour
    el('thickness').hidden = !settings.showWidth
    el('opacityRail').hidden = !settings.showOpacity
    slider.max = size.max = String(settings.max)
    slider.min = size.min = String(settings.min)
    slider.step = size.step = String(settings.step)
    render()
  }
}

export function createColourWheel(options: ColourWheelOptions = {}) {
  const listeners = new Set<(value: ColourValue) => void>()
  let render: ReturnType<typeof bindWheel> | undefined
  let value: ColourValue = { colour: '#000000', opacity: 1, width: 1 }
  let settings: Required<WheelSettings> = {
    label: 'Colour',
    showColour: true,
    showOpacity: options.opacity !== undefined,
    showWidth: options.width !== undefined,
    min: 0.5,
    max: 100,
    step: 0.25,
  }
  function configure(patch: WheelSettings & Partial<ColourValue>) {
    const config = { ...settings }
    for (const key of Object.keys(settings) as (keyof WheelSettings)[])
      if (patch[key] !== undefined) Object.assign(config, { [key]: patch[key] })
    const { min, max, step } = config
    if (![min, max, step].every(Number.isFinite) || min < 0 || max < min || step <= 0)
      throw new RangeError('Invalid width range')
    const colour = normalise(patch.colour ?? value.colour)
    if (!colour) throw new TypeError('Expected a hex colour')
    const opacity = patch.opacity ?? value.opacity
    if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1)
      throw new RangeError('Invalid opacity')
    const width = patch.width ?? value.width
    if (!Number.isFinite(width)) throw new RangeError('Invalid width')
    settings = config
    value = { colour, width: Math.max(min, Math.min(max, width)), opacity }
    render?.(value, settings)
  }
  configure(options)
  function changed(next: ColourValue) {
    value = next
    options.onChange?.({ ...value })
    for (const fn of listeners) fn({ ...value })
  }
  const view = controlView('colourWheel', css, options, (root) => {
    const panel = root.ownerDocument.createElement('section')
    panel.className = 'panel'
    panel.setAttribute('part', 'colour-wheel')
    root.append(panel)
    render = bindWheel(
      panel,
      changed,
      options.onApply ? () => options.onApply!({ ...value }) : undefined,
    )
    makeIcons(
      {
        check: () => createElement(Check),
        sun: () => createElement(Sun),
        blend: () => createElement(Blend),
      },
      options.icon,
    ).replace(panel)
    render(value, settings)
    return () => {
      render = undefined
    }
  })
  return {
    ...view,
    get element() {
      return view.element
    },
    get value() {
      return { ...value }
    },
    setColour(colour: string) {
      configure({ colour })
    },
    setValue(patch: Partial<ColourValue>) {
      configure(patch)
    },
    configure,
    subscribe(fn: (value: ColourValue) => void) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    dispose() {
      listeners.clear()
      view.dispose()
    },
  }
}
export type ColourWheel = ReturnType<typeof createColourWheel>
