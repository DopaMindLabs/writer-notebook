import { DAB_SIZE } from './watercolour.js'
import RBush from 'rbush'
import type { BBox } from './ink.js'
import { empty, extend, width, height, hits, STRIDE, type Path, type Point } from './ink.js'

import { connector, contains, type Shape, type Connector } from './figures.js'

export type Card = { kind: 'note' | 'text'; text: string; colour: string }
export type Picture = { kind: 'image'; bytes: ArrayBuffer; mime: string }
export type Item = BBox & { id: string; order: number } & (
    ({ kind: 'ink' } & Path) | Card | Shape | Picture | Connector
  )
export type Edit = { before: Item[]; after: Item[] }
export type Paper = 'blank' | 'dots' | 'lines' | 'grid'

export function bounds(items: BBox[]) {
  const b = empty()
  for (const item of items) extend(b, item)
  return b
}
export function move(item: Item, from: BBox, to: BBox): Item {
  const sx = width(to) / width(from),
    sy = height(to) / height(from)
  const x = (v: number) => to.minX + (v - from.minX) * sx
  const y = (v: number) => to.minY + (v - from.minY) * sy
  const rect = (b: BBox) => ({ minX: x(b.minX), minY: y(b.minY), maxX: x(b.maxX), maxY: y(b.maxY) })
  if ('start' in item) {
    const point = (p: Point) => ({ x: x(p.x), y: y(p.y) })
    return {
      ...item,
      ...connector(item.kind, point(item.start), point(item.end), {
        ...item.brush,
        width: item.brush.width * sx,
      }),
    }
  }
  if ('thickness' in item && item.thickness !== undefined) {
    return { ...item, ...rect(item), thickness: item.thickness * Math.min(sx, sy) }
  }
  if (item.kind !== 'ink') return { ...item, ...rect(item) }
  // Selection resizing is uniform so the ink scales with the board.
  const parts = item.parts.map((part) => {
    const d = part.data.slice()
    for (let k = 0; k < d.length; k += STRIDE) {
      for (let j = 0; j < 4; j++) {
        d[k + 2 * j] = x(d[k + 2 * j])
        d[k + 2 * j + 1] = y(d[k + 2 * j + 1])
        d[k + 8 + j] *= sx
      }
    }
    if (part.wash) {
      const dabs = part.wash.dabs.slice()
      for (let j = 0; j < dabs.length; j += DAB_SIZE) {
        dabs[j] = x(dabs[j])
        dabs[j + 1] = y(dabs[j + 1])
        dabs[j + 2] *= sx
      }
      return { ...rect(part), data: d, wash: { ...part.wash, dabs } }
    }
    return { ...rect(part), data: d }
  })
  return { ...item, ...rect(item), parts, brush: { ...item.brush, width: item.brush.width * sx } }
}

export class Board {
  private readonly tree = new RBush<Item>()
  all() {
    return this.tree.all()
  }
  get extent(): BBox {
    const { minX, minY, maxX, maxY } = this.tree.toJSON()
    return { minX, minY, maxX, maxY }
  }
  private past: Edit[] = []
  private future: Edit[] = []
  private next = 0
  constructor(items: Item[] = []) {
    this.tree.load(items)
    for (const item of items) this.next = Math.max(this.next, item.order)
  }
  id() {
    return {
      id:
        crypto.randomUUID?.() ??
        Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
          b.toString(16).padStart(2, '0'),
        ).join(''),
      order: (this.next = Math.max(this.next + 1, Date.now() * 1024)),
    }
  }
  visible(view: BBox) {
    return this.tree.search(view).sort((a, b) => a.order - b.order)
  }
  at(p: Point, r: number) {
    const list = this.visible({ minX: p.x - r, minY: p.y - r, maxX: p.x + r, maxY: p.y + r })
    return list.reverse().filter((item) => {
      if ('parts' in item) return hits(item, p, r)
      if ('text' in item || item.kind === 'image') return true
      return contains(item, p, r)
    })
  }
  get undoable() {
    return this.past.length > 0
  }
  get redoable() {
    return this.future.length > 0
  }
  private apply(change: Edit) {
    for (const old of change.before) this.tree.remove(old)
    this.tree.load(change.after)
    return change
  }
  edit(before: Item[], after: Item[]) {
    const edit = { before, after }
    this.future.length = 0
    this.past.push(edit)
    if (this.past.length > 100) this.past.shift()
    return this.apply(edit)
  }
  undo() {
    const edit = this.past.pop()
    if (edit) {
      this.future.push(edit)
      return this.apply({ before: edit.after, after: edit.before })
    }
  }
  redo() {
    const edit = this.future.pop()
    if (edit) {
      this.past.push(edit)
      return this.apply(edit)
    }
  }
}
