import RBush, { type BBox } from 'rbush'

export type Pen = 'pen' | 'pencil' | 'marker'
export type Tool = Pen | 'eraser' | 'hand'
export type Paper = 'lined' | 'dots' | 'plain'
export type Point = { x: number; y: number }
export type Sample = Point & { p: number }
export type Camera = Point & { zoom: number }
export type Stroke = BBox & {
  id: number
  pen: Pen
  colour: string
  width: number
  points: Sample[]
}
export type Change = { add: Stroke[]; remove: Stroke[] }
export const clamp = (x: number, low: number, high: number) => Math.min(high, Math.max(low, x))

// Keep the paper coordinate under the pointer fixed as the camera moves.
export function world(c: Camera, s: Point): Point {
  return { x: c.x + s.x / c.zoom, y: c.y + s.y / c.zoom }
}

export function zoomAt(c: Camera, anchor: Point, screen: Point, zoom: number) {
  c.zoom = clamp(zoom, 0.125, 8)
  c.x = anchor.x - screen.x / c.zoom
  c.y = anchor.y - screen.y / c.zoom
}

export function finish(
  id: number,
  pen: Pen,
  colour: string,
  width: number,
  points: Sample[],
): Stroke {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity
  for (const { x, y } of points) {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  return {
    id,
    pen,
    colour,
    width,
    points,
    minX: minX - width,
    minY: minY - width,
    maxX: maxX + width,
    maxY: maxY + width,
  }
}

function segmentDistanceSquared(p: Point, a: Point, b: Point) {
  const x = b.x - a.x,
    y = b.y - a.y
  const t = clamp(((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1), 0, 1)
  return (p.x - a.x - t * x) ** 2 + (p.y - a.y - t * y) ** 2
}

export function touches(s: Stroke, p: Point, radius: number) {
  const r2 = (radius + s.width / 2) ** 2
  for (let i = 0; i < s.points.length; i++) {
    if (segmentDistanceSquared(p, s.points[i], s.points[Math.max(0, i - 1)]) <= r2) return true
  }
  return false
}

export class Notebook {
  readonly index = new RBush<Stroke>()
  private past: Change[] = []
  private future: Change[] = []
  nextId = 1
  constructor(strokes: Stroke[] = []) {
    this.index.load(strokes)
    for (const s of strokes) this.nextId = Math.max(s.id + 1, this.nextId)
  }
  // Give simultaneous tabs independent IDs. Existing strokes still sort below new ink.
  allocateId() {
    const stamp = Date.now() * 1024 + Math.floor(Math.random() * 1024)
    this.nextId = Math.max(stamp, this.nextId)
    return this.nextId++
  }
  inBox(box: BBox) {
    return this.index.search(box).sort((a, b) => a.id - b.id)
  }
  get canUndo() {
    return this.past.length > 0
  }
  get canRedo() {
    return this.future.length > 0
  }
  private apply(change: Change) {
    for (const s of change.remove) this.index.remove(s)
    if (change.add.length) this.index.load(change.add)
    return change
  }
  edit(change: Change) {
    this.future = []
    this.past.push(change)
    if (this.past.length > 100) this.past.shift()
    return this.apply(change)
  }
  undo() {
    const change = this.past.pop()
    if (!change) return
    this.future.push(change)
    return this.apply({ add: change.remove, remove: change.add })
  }
  redo() {
    const change = this.future.pop()
    if (!change) return
    this.past.push(change)
    return this.apply(change)
  }
}
