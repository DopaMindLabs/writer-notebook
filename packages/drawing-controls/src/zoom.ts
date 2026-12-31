import { createElement, Minus, Plus, Scan } from 'lucide'
import { createToolbar } from './toolbar.js'
import type { ControlOptions } from './dom.js'
export interface ZoomOptions extends ControlOptions {
  value?: number
  min?: number
  max?: number
  step?: number
  onChange?: (value: number) => void
  onFit?: () => void
}
export function createZoomControls(options: ZoomOptions = {}) {
  const { min = 0.125, max = 8, step = Math.SQRT2 } = options
  if (![min, max, step].every(Number.isFinite) || min <= 0 || min > max || step <= 1)
    throw new RangeError('Invalid zoom range')
  function clamp(n: number) {
    if (!Number.isFinite(n)) throw new RangeError('Invalid zoom')
    return Math.min(max, Math.max(min, n))
  }
  const listeners = new Set<(factor: number) => void>()
  let value = clamp(options.value ?? 1)
  function percent() {
    const span = document.createElement('span')
    span.textContent = (value === 0.125 ? '12.5' : Math.round(value * 100)) + '%'
    span.setAttribute('part', 'percent')
    return span
  }
  const bar = createToolbar({
    ...options,
    label: 'Zoom',
    tools: [
      {
        id: 'out',
        label: 'Zoom out',
        icon: () => createElement(Minus),
        action: () => change(value / step),
      },
      { id: 'actual', label: 'Actual size', icon: percent, action: () => change(1) },
      {
        id: 'in',
        label: 'Zoom in',
        icon: () => createElement(Plus),
        action: () => change(value * step),
      },
      ...(options.onFit
        ? [
            'divider',
            { id: 'fit', label: 'Fit', icon: () => createElement(Scan), action: options.onFit },
          ]
        : []),
    ],
  })
  function setValue(next: number) {
    value = clamp(next)
    bar.update('actual', { icon: percent })
    bar.setDisabled('in', value >= max)
    bar.setDisabled('out', value <= min)
  }
  function change(next: number) {
    setValue(next)
    options.onChange?.(value)
    for (const listener of listeners) listener(value)
  }
  setValue(value)
  return {
    mount(parent: HTMLElement) {
      const e = bar.mount(parent)
      e.dataset.drawingUi = 'zoom'
      return e
    },
    unmount: bar.unmount,
    subscribe(listener: (factor: number) => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    dispose() {
      listeners.clear()
      bar.dispose()
    },
    setTheme: bar.setTheme,
    get element() {
      return bar.element
    },
    get value() {
      return value
    },
    setValue,
  }
}
export type ZoomControls = ReturnType<typeof createZoomControls>
