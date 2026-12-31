import css from './base.css?inline'
export type IconRenderer = (name: string) => Element | null | undefined
export interface ControlOptions {
  theme?: ControlTheme
  icon?: IconRenderer
  inline?: boolean
}
export function makeIcons(defaults: Record<string, () => Element>, render?: IconRenderer) {
  function icon(name: string) {
    const node = render?.(name) ?? defaults[name]()
    node.setAttribute('aria-hidden', 'true')
    node.setAttribute('part', 'icon icon-' + name)
    node.classList.add('lucide', 'lucide-' + name)
    return node
  }
  function replace(root: ParentNode) {
    for (const element of root.querySelectorAll<HTMLElement>('[data-lucide]'))
      element.replaceWith(icon(element.dataset.lucide!))
  }
  return { icon, replace }
}
export type Icons = ReturnType<typeof makeIcons>
export const press = (item: Element, on: boolean) => item.setAttribute('aria-pressed', String(on))
export function lookup(root: ParentNode) {
  const el = (id: string) => root.querySelector<HTMLElement>('#' + id)!
  return {
    el,
    btn: (id: string) => el(id) as HTMLButtonElement,
    field: (id: string) => el(id) as HTMLInputElement,
  }
}
const tokens = {
  background: 'surface',
  accent: 'accent',
  active: 'active',
  surface: 'surface',
  foreground: 'foreground',
  muted: 'muted',
  hover: 'hover',
  field: 'field',
  border: 'border',
  danger: 'danger',
  shadow: 'shadow',
  font: 'font',
  radius: 'radius',
  buttonRadius: 'button-radius',
  buttonSize: 'button-size',
  gap: 'gap',
  iconSize: 'icon-size',
  iconStroke: 'icon-stroke',
  panelWidth: 'panel-width',
  panelHeight: 'panel-height',
  scheme: 'scheme',
}
export type ControlTheme = Partial<Record<keyof typeof tokens, string>>

type View = 'toolbar' | 'colourWheel' | 'paletteManager' | 'zoom'
export function controlView(
  name: View,
  style: string,
  options: ControlOptions,
  build: (root: ShadowRoot) => void | (() => void),
) {
  let element: HTMLElement | undefined,
    cleanup: (() => void) | void,
    disposed = false
  let current = options.theme ?? {}
  function applyTheme() {
    if (!element) return
    for (const prop of Object.values(tokens)) element.style.removeProperty('--drawing-' + prop)
    for (const key of Object.keys(tokens) as (keyof ControlTheme)[]) {
      const value = current[key]
      if (value !== undefined) element.style.setProperty('--drawing-' + tokens[key], value)
    }
  }
  function setTheme(theme: ControlTheme) {
    current = { ...theme }
    applyTheme()
  }
  function unmount() {
    cleanup?.()
    cleanup = undefined
    element?.remove()
    element?.shadowRoot?.replaceChildren()
    element = undefined
  }
  function mount(parent: HTMLElement) {
    if (disposed) throw new Error('Control has been disposed')
    unmount()
    const host = parent.ownerDocument.createElement('div')
    element = host
    host.dataset.drawingUi = name
    host.toggleAttribute('data-inline', !!options.inline)
    applyTheme()
    const root = host.attachShadow({ mode: 'open' })
    const sheet = parent.ownerDocument.createElement('style')
    sheet.textContent = css + style
    root.append(sheet)
    parent.append(host)
    try {
      cleanup = build(root)
    } catch (error) {
      unmount()
      throw error
    }
    return host
  }
  function dispose() {
    unmount()
    disposed = true
  }
  return {
    mount,
    unmount,
    dispose,
    setTheme,
    get element() {
      return element
    },
  }
}
