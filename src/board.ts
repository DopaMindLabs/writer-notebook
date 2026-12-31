import RBush, { type BBox } from 'rbush'
import { empty, extend, width, height, hits, Trace, STRIDE, type Path, type Point } from './ink.ts'

export type Card = { kind: 'note' | 'text'; text: string; colour: string }
export type Shape = { kind: 'box' | 'ellipse'; colour: string }
export type Arrow = Path & { kind: 'arrow'; start: Point; end: Point }
export type Picture = { kind: 'image'; bytes: ArrayBuffer; mime: string }
export type Item = BBox & { id: string; order: number } & (
    ({ kind: 'ink' } & Path) | Card | Shape | Picture | Arrow
  )
export type Edit = { before: Item[]; after: Item[] }
export type Paper = 'blank' | 'dots' | 'lines' | 'grid'

export function bounds(items: BBox[]) {
  const b = empty()
  for (const item of items) extend(b, item)
  return b
}
// An arrow is an editable object with three straight spans. Use the same
// antialiasing and precise hit testing as the pen, including at the tip.
export function arrow(start: Point, end: Point, size: number, colour: string): Arrow & BBox {
  const dx = end.x - start.x,
    dy = end.y - start.y
  const ratio = Math.min(0.32, (size * 6) / Math.max(0.001, Math.hypot(dx, dy)))
  const brush = { colour, width: size, opacity: 1 }
  const starts = [
    start,
    ...[-1, 1].map((side) => ({
      x: end.x - (dx + side * dy * 0.72) * ratio,
      y: end.y - (dy - side * dx * 0.72) * ratio,
    })),
  ]
  const parts = starts.map((p) => {
    const line = new Trace(brush, 1)
    line.add({ ...p, p: 0.5 })
    line.add({ ...end, p: 0.5 })
    return line.tail()
  })
  return { kind: 'arrow', start, end, brush, parts, ...bounds(parts) }
}
export function move(item: Item, from: BBox, to: BBox): Item {
  const sx = width(to) / width(from),
    sy = height(to) / height(from)
  const x = (v: number) => to.minX + (v - from.minX) * sx
  const y = (v: number) => to.minY + (v - from.minY) * sy
  const rect = (b: BBox) => ({ minX: x(b.minX), minY: y(b.minY), maxX: x(b.maxX), maxY: y(b.maxY) })
  if (item.kind === 'arrow') {
    const point = (p: Point) => ({ x: x(p.x), y: y(p.y) })
    return {
      ...item,
      ...arrow(point(item.start), point(item.end), item.brush.width * sx, item.brush.colour),
    }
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
    return { ...rect(part), data: d }
  })
  return { ...item, ...rect(item), parts, brush: { ...item.brush, width: item.brush.width * sx } }
}

export class Board {
  readonly tree = new RBush<Item>()
  private past: Edit[] = []
  private future: Edit[] = []
  private next = 0
  constructor(items: Item[]) {
    this.tree.load(items)
    for (const item of items) this.next = Math.max(this.next, item.order)
  }
  id() {
    return {
      id: crypto.randomUUID(),
      order: (this.next = Math.max(this.next + 1, Date.now() * 1024)),
    }
  }
  visible(view: BBox) {
    return this.tree.search(view).sort((a, b) => a.order - b.order)
  }
  at(p: Point, r: number) {
    const list = this.visible({ minX: p.x - r, minY: p.y - r, maxX: p.x + r, maxY: p.y + r })
    return list.reverse().filter((item) => !('parts' in item) || hits(item, p, r))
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
