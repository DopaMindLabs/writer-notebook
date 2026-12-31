import {
  createElement,
  PenTool,
  Pencil,
  Highlighter,
  Paintbrush,
  Eraser,
  Hand,
  Undo2,
  Redo2,
} from 'lucide'
import { controlView, press, type ControlOptions } from './dom.js'
import css from './toolbar.css?inline'

// Short names supply a default label and icon only. They never dispatch engine commands.
const shortcuts = new Map<string, readonly [string, typeof PenTool]>([
  ['pen', ['Pen', PenTool] as const],
  ['pencil', ['Pencil', Pencil] as const],
  ['marker', ['Highlighter', Highlighter] as const],
  ['eraser', ['Eraser', Eraser] as const],
  ['hand', ['Pan', Hand] as const],
  ['draw', ['Drawing tools', Paintbrush] as const],
  ['undo', ['Undo', Undo2] as const],
  ['redo', ['Redo', Redo2] as const],
] as const)
export interface Tool {
  id: string
  label: string
  icon?: () => Element
  /** Actions run without changing the persistent selection. */
  action?: () => void
  disabled?: boolean
}
export type ToolbarItem = string | Tool
export interface ToolbarOptions extends ControlOptions {
  tools: readonly ToolbarItem[]
  label?: string
  active?: string | null
  orientation?: 'horizontal' | 'vertical'
  onSelect?: (id: string) => void
}
export function createToolbar(options: ToolbarOptions) {
  const items = options.tools.map((item) => {
    if (typeof item !== 'string') return { ...item }
    if (item === 'divider') return null
    const preset = shortcuts.get(item)
    return {
      id: item,
      label: preset?.[0] ?? item,
      icon: preset ? () => createElement(preset[1]) : undefined,
    } as Tool
  })
  const tools = new Map<string, Tool>()
  const buttons = new Map<string, HTMLButtonElement>()
  const expanded = new Map<string, boolean>()
  const listeners = new Set<(id: string) => void>()
  for (const item of items)
    if (item) {
      if (!/^[a-zA-Z][\w-]*$/.test(item.id) || tools.has(item.id))
        throw new Error('Invalid or duplicate toolbar id: ' + item.id)
      tools.set(item.id, item)
    }
  let active = options.active ?? null
  function tool(id: string) {
    const item = tools.get(id)
    if (!item) throw new RangeError('Unknown tool: ' + id)
    return item
  }
  if (active !== null) tool(active)
  function setActive(id: string | null) {
    if (id !== null) tool(id)
    active = id
    for (const [key, b] of buttons) if (!tool(key).action) press(b, id === key)
  }
  function activate(id: string) {
    const item = tool(id)
    if (item.disabled) return
    if (item.action) {
      item.action()
      return
    }
    setActive(id)
    options.onSelect?.(id)
    for (const fn of listeners) fn(id)
  }
  function paint(item: Tool) {
    const b = buttons.get(item.id)
    if (!b) return
    b.disabled = !!item.disabled
    b.title = item.label
    b.setAttribute('aria-label', item.label)
    const art = options.icon?.(item.id) ?? item.icon?.()
    if (art) {
      art.setAttribute('aria-hidden', 'true')
      art.setAttribute(
        'part',
        [art.getAttribute('part'), 'icon', 'icon-' + item.id].filter(Boolean).join(' '),
      )
      if (art.localName === 'svg') art.classList.add('lucide')
    }
    b.replaceChildren(art ?? item.label)
    if (item.action) b.removeAttribute('aria-pressed')
    else press(b, active === item.id)
    if (expanded.has(item.id)) b.setAttribute('aria-expanded', String(expanded.get(item.id)))
  }
  const view = controlView('toolbar', css, options, (root) => {
    const doc = root.ownerDocument
    const nav = doc.createElement('div')
    const vertical = options.orientation === 'vertical'
    nav.className = 'bar' + (vertical ? ' vertical' : '')
    nav.setAttribute('role', 'toolbar')
    nav.setAttribute('aria-label', options.label ?? 'Tools')
    nav.setAttribute('aria-orientation', vertical ? 'vertical' : 'horizontal')
    nav.setAttribute('part', 'toolbar')
    root.append(nav)
    for (const item of items) {
      if (!item) {
        const divider = doc.createElement('span')
        divider.className = 'divider'
        divider.setAttribute('part', 'divider')
        nav.append(divider)
        continue
      }
      const b = doc.createElement('button')
      b.type = 'button'
      b.id = item.id
      b.dataset.tool = item.id
      b.setAttribute('part', 'tool tool-' + item.id)
      b.onclick = () => activate(item.id)
      buttons.set(item.id, b)
      nav.append(b)
      paint(item)
    }
    nav.onkeydown = (e) => {
      const list = [...buttons.values()].filter((b) => !b.disabled)
      const current = list.indexOf(root.activeElement as HTMLButtonElement)
      if (current < 0) return
      if (e.key === 'Home') list[0].focus()
      else if (e.key === 'End') list[list.length - 1].focus()
      else if (e.key === (vertical ? 'ArrowDown' : 'ArrowRight'))
        list[(current + 1) % list.length].focus()
      else if (e.key === (vertical ? 'ArrowUp' : 'ArrowLeft'))
        list[(current + list.length - 1) % list.length].focus()
      else return
      e.preventDefault()
    }
    return () => {
      buttons.clear()
    }
  })
  return {
    ...view,
    get element() {
      return view.element
    },
    get active() {
      return active
    },
    setActive,
    activate,
    setDisabled(id: string, disabled: boolean) {
      tool(id).disabled = disabled
      const b = buttons.get(id)
      if (b) b.disabled = disabled
    },
    setExpanded(id: string, value: boolean) {
      tool(id)
      expanded.set(id, value)
      buttons.get(id)?.setAttribute('aria-expanded', String(value))
    },
    update(id: string, patch: Partial<Pick<Tool, 'icon' | 'label' | 'disabled'>>) {
      const item = tool(id)
      Object.assign(item, patch)
      paint(item)
    },
    subscribe(fn: (id: string) => void) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    dispose() {
      view.dispose()
      listeners.clear()
    },
  }
}
export type Toolbar = ReturnType<typeof createToolbar>
