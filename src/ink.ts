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

// The renderer only commits samples past this window. Each pen gesture
// retains up to eight raw neighbours on either side of the sample being fit.
export const SMOOTHING_WINDOW = 8
const FIT_RADIUS = 8 // CSS pixels along the trace, independent of canvas zoom
const DIRECTION_SPAN = 1 // CSS pixel
type Knot = Sample & { distance: number; corner: boolean }

export class PenSmoother {
  private readonly recent: Knot[] = []

  add(points: Sample[], point: Sample, zoom: number) {
    points.push(point)
    const raw = this.recent,
      last = raw.at(-1)
    const distance = last
      ? last.distance + Math.hypot(point.x - last.x, point.y - last.y) * zoom
      : 0
    raw.push({ ...point, distance, corner: false })
    if (raw.length > 2 * SMOOTHING_WINDOW + 1) raw.shift()

    // Measure direction over a pixel before locking in a corner. Shorter
    // steps can alternate horizontal and vertical on a digitised diagonal.
    for (let i = raw.length - 2; i > 0; i--) {
      const b = raw[i]
      if (last && last.distance - b.distance >= DIRECTION_SPAN) break
      let left = i - 1
      while (left > 0 && b.distance - raw[left].distance < DIRECTION_SPAN) left--
      const a = raw[left]
      const dx = b.x - a.x,
        dy = b.y - a.y,
        ex = point.x - b.x,
        ey = point.y - b.y
      // Preserve reversals and turns of about 72 degrees or more.
      const dot = dx * ex + dy * ey
      b.corner = dot <= 0 || dot * dot < 0.1 * (dx * dx + dy * dy) * (ex * ex + ey * ey)
    }

    // Reusing an earlier correction pulls faster parts of a curve inwards.
    // Always refit from raw samples and leave the newest point at the tip.
    for (let i = Math.max(1, raw.length - 1 - SMOOTHING_WINDOW); i < raw.length - 1; i++) {
      points[points.length - raw.length + i] = fitPoint(raw, i, zoom)
    }
  }
}

function fitPoint(raw: Knot[], i: number, zoom: number): Sample {
  const a = raw[i - 1],
    b = raw[i],
    c = raw[i + 1]
  const original = { x: b.x, y: b.y, p: b.p }
  const prev = b.distance - a.distance,
    next = c.distance - b.distance
  if (b.corner || prev <= 0 || next <= 0 || prev >= FIT_RADIUS || next >= FIT_RADIUS)
    return original

  // Stop the fit at corners, then estimate the local direction of travel.
  let first = i - 1,
    last = i + 1
  while (first > 0 && i - first < SMOOTHING_WINDOW && !raw[first].corner) first--
  while (last < raw.length - 1 && !raw[last].corner) last++
  let start = i - 1,
    end = i + 1
  while (start > first && b.distance - raw[start].distance < DIRECTION_SPAN) start--
  while (end < last && raw[end].distance - b.distance < DIRECTION_SPAN) end++
  const dx = raw[end].x - raw[start].x,
    dy = raw[end].y - raw[start].y
  const length = Math.hypot(dx, dy)
  if (!length) return original
  const nx = -dy / length,
    ny = dx / length

  // In local tangent/normal coordinates a circle (or line) satisfies
  // y = offset + slope*x + bend*q, with q = x² + y². Accumulate the
  // weighted normal equations, smoothly reducing influence with distance.
  let count = 0,
    sum = 0,
    sx = 0,
    sq = 0,
    sxx = 0,
    sxq = 0,
    sqq = 0,
    sy = 0,
    sxy = 0,
    sqy = 0
  for (let j = first; j <= last; j++) {
    const p = raw[j]
    const t = (p.distance - b.distance) / FIT_RADIUS
    if (Math.abs(t) >= 1) continue
    const weight = (1 - t * t) ** 2
    const u = (p.x - b.x) * zoom,
      v = (p.y - b.y) * zoom
    const x = u * ny - v * nx
    const y = u * nx + v * ny
    const q = u * u + v * v
    count++
    sum += weight
    sx += weight * x
    sq += weight * q
    sxx += weight * x * x
    sxq += weight * x * q
    sqq += weight * q * q
    sy += weight * y
    sxy += weight * y * x
    sqy += weight * y * q
  }
  if (count < 4) return original

  // Solve only for offset and bend. Leave poorly constrained fits alone.
  const c00 = sxx * sqq - sxq * sxq,
    c01 = sq * sxq - sx * sqq,
    c02 = sx * sxq - sq * sxx
  const det = sum * c00 + sx * c01 + sq * c02
  if (!(det > 1e-10)) return original
  const offset = (c00 * sy + c01 * sxy + c02 * sqy) / det
  const bend = (c02 * sy + (sx * sq - sum * sxq) * sxy + (sum * sxx - sx * sx) * sqy) / det

  // Our quadratic joins start and end at chord midpoints. Compensate for
  // their inward shift using the mean sag of the two adjacent chords.
  const shift = offset - (bend * (prev * prev + next * next)) / 8
  if (!Number.isFinite(shift) || Math.abs(shift) > 0.6) return original
  const t = prev / (prev + next)
  return {
    x: b.x + nx * (shift / zoom),
    y: b.y + ny * (shift / zoom),
    p: b.p + 0.5 * (a.p + t * (c.p - a.p) - b.p),
  }
}

export function bounds(points: Sample[], width: number, from = 0, to = points.length): BBox {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity
  for (let i = from; i < to; i++) {
    const { x, y } = points[i]
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  return {
    minX: minX - width,
    minY: minY - width,
    maxX: maxX + width,
    maxY: maxY + width,
  }
}

export function finish(
  id: number,
  pen: Pen,
  colour: string,
  width: number,
  points: Sample[],
): Stroke {
  return { id, pen, colour, width, points, ...bounds(points, width) }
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
