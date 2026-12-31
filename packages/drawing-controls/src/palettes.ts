import { createElement, ChevronDown, Plus, BookmarkPlus, SquarePen, Check, X } from 'lucide'
import { ColourBook, type Collection } from './book.js'
import { normalise } from './colour.js'
import { controlView, makeIcons, type ControlOptions } from './dom.js'
import { bindPalettes } from './swatches.js'
import css from './palettes.css?inline'

export { type Collection, pigments } from './book.js'
export interface PaletteModel {
  readonly palettes: Collection[]
  readonly current: Collection
  readonly index: number
  readonly custom: boolean
  readonly editable: boolean
  save: (colour: string) => boolean
  create: (name: string, firstColour: string) => void
  select: (index: number) => void
  remove: (index: number) => void
  rename: (name: string) => void
  delete: () => void
}

export interface PaletteOptions extends ControlOptions {
  presets?: readonly Collection[]
  colour?: string
  onSelect?: (colour: string) => void
  /** Initial serialised palette book. Takes precedence over storage. */
  saved?: string
  /** Persistence is opt-in. A key alone uses the browser's local storage. */
  storageKey?: string
  storage?: Pick<Storage, 'getItem' | 'setItem'>
  onStorageError?: (error: unknown) => void
}

export function createPaletteManager(options: PaletteOptions = {}) {
  const { storageKey: key } = options
  let saved = options.saved
  if (key && saved === undefined) {
    try {
      saved = (options.storage ?? localStorage).getItem(key) ?? undefined
    } catch (error) {
      options.onStorageError?.(error)
    }
  }
  const book = new ColourBook(saved, options.presets)
  const listeners = new Set<() => void>()
  function changed() {
    if (key) {
      try {
        ;(options.storage ?? localStorage).setItem(key, book.serialise())
      } catch (error) {
        options.onStorageError?.(error)
      }
    }
    swatches?.refresh()
    for (const fn of listeners) fn()
  }
  function valid(value: string) {
    const colour = normalise(value)
    if (!colour) throw new TypeError('Expected a hex colour')
    return colour
  }
  function check(index: number, length: number) {
    if (!Number.isInteger(index) || index < 0 || index >= length)
      throw new RangeError('Index out of range')
  }
  function requireCustom() {
    if (!book.custom) throw new Error('Only named user palettes can be renamed or deleted.')
  }
  let colour = valid(options.colour ?? '#000000')
  let swatches: ReturnType<typeof bindPalettes> | undefined
  function setColour(next: string) {
    colour = valid(next)
    swatches?.highlight()
  }
  const view = controlView('paletteManager', css, options, (root) => {
    const panel = root.ownerDocument.createElement('section')
    panel.className = 'panel'
    panel.setAttribute('part', 'palette-manager')
    root.append(panel)
    const icons = makeIcons(
      {
        'chevron-down': () => createElement(ChevronDown),
        plus: () => createElement(Plus),
        'bookmark-plus': () => createElement(BookmarkPlus),
        'square-pen': () => createElement(SquarePen),
        check: () => createElement(Check),
        x: () => createElement(X),
      },
      options.icon,
    )
    swatches = bindPalettes(
      panel,
      api,
      () => colour,
      (next) => {
        setColour(next)
        options.onSelect?.(next)
      },
      icons,
      !options.presets,
    )
    icons.replace(panel)
    return () => {
      swatches = undefined
    }
  })
  const api = {
    ...view,
    get element() {
      return view.element
    },
    get colour() {
      return colour
    },
    setColour,
    resetView() {
      swatches?.reset()
    },
    dispose() {
      view.dispose()
      listeners.clear()
    },
    get index() {
      return book.index
    },
    get palettes() {
      return structuredClone(book.palettes)
    },
    get current() {
      return structuredClone(book.current)
    },
    get editable() {
      return book.editable
    },
    get custom() {
      return book.custom
    },
    select(index: number) {
      check(index, book.palettes.length)
      book.index = index
      changed()
    },
    create(name: string, firstColour = colour) {
      const error = book.name(name, valid(firstColour), false)
      if (error) throw new Error(error)
      changed()
    },
    rename(name: string) {
      requireCustom()
      const error = book.name(name, '', true)
      if (error) throw new Error(error)
      changed()
    },
    save(value = colour) {
      const added = book.save(valid(value))
      changed()
      return added
    },
    remove(index: number) {
      if (!book.editable) throw new Error('Built-in palettes are read-only.')
      check(index, book.current.colours.length)
      book.remove(index)
      changed()
    },
    delete() {
      requireCustom()
      book.delete()
      changed()
    },
    serialise() {
      return book.serialise()
    },
    subscribe(fn: () => void) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
  }
  return api
}
export type PaletteManager = ReturnType<typeof createPaletteManager>
