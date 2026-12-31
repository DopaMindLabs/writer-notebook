import { smoothCurve } from './spline.js'
import { nib, speedAt, type Nib, type Brush } from './brushes.js'
import { layWash, washHit, type Wash } from './watercolour.js'
import { clamp, cubic, distance, STRIDE, type Point, type Sample } from './geometry.js'
export { clamp, cubic, distance, STRIDE, type Point, type Sample } from './geometry.js'
export type { Brush, BrushTip } from './brushes.js'
export type BBox = { minX: number; minY: number; maxX: number; maxY: number }
export type Camera = Point & { zoom: number }
export type Part = BBox & { data: Float64Array; wash?: Wash }
export type Path = { brush: Brush; parts: Part[] }
export const world = (c: Camera, p: Point) => ({ x: c.x + p.x / c.zoom, y: c.y + p.y / c.zoom })
export function zoomAt(c: Camera, anchor: Point, p: Point, scale: number) {
  c.zoom = clamp(scale, 0.125, 8)
  c.x = anchor.x - p.x / c.zoom
  c.y = anchor.y - p.y / c.zoom
}
export function empty(): BBox {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
}
export function extend(a: BBox, b: BBox) {
  a.minX = Math.min(a.minX, b.minX)
  a.minY = Math.min(a.minY, b.minY)
  a.maxX = Math.max(a.maxX, b.maxX)
  a.maxY = Math.max(a.maxY, b.maxY)
  return a
}
export const overlaps = (a: BBox, b: BBox) =>
  a.minX <= b.maxX && a.minY <= b.maxY && a.maxX >= b.minX && a.maxY >= b.minY
export function box(x: number, y: number, w: number, h: number): BBox {
  return { minX: x, minY: y, maxX: x + w, maxY: y + h }
}
export const width = (b: BBox) => b.maxX - b.minX
export const height = (b: BBox) => b.maxY - b.minY

const BLOCK = 64,
  OVERLAP = 48
function radius(p: Sample, b: Brush) {
  if (b.tip === 'monoline') return b.width * 0.5
  if (b.tip === 'brush') return b.width * (0.045 + 0.91 * p.p)
  return b.width * (0.16 + 0.68 * p.p)
}
function slope(a: number, b: number, c: number) {
  const u = b - a,
    v = c - b
  return u * v > 0 ? (2 * u * v) / (u + v) : 0
}

function fit(
  points: Sample[],
  zoom: number,
  brush: Brush,
  first: number,
  end: number,
  nibs?: Nib[],
  final = false,
  previous?: Part,
  prediction?: Sample,
): Part {
  const begin = Math.max(0, first - OVERLAP)
  const curve = smoothCurve(points.slice(begin, Math.min(points.length, end + OVERLAP + 1)), zoom)
  const count = Math.max(1, end - first + (prediction ? 1 : 0))
  const data = new Float64Array(count * STRIDE)
  const bounds = empty()
  const r = (i: number) => {
    const j = clamp(i, 0, points.length - 1)
    return nibs?.[j].radius ?? radius(points[j], brush)
  }
  for (let n = 0; n < count; n++) {
    const i = first + n,
      j = (i - begin) * 6,
      k = n * STRIDE
    if (i < end) {
      for (let v = 0; v < 8; v++) data[k + v] = curve[j + v]
    } else {
      const a = points[i],
        b = prediction ?? a
      for (let d = 0; d < 4; d++) {
        data[k + 2 * d] = a.x + ((b.x - a.x) * d) / 3
        data[k + 2 * d + 1] = a.y + ((b.y - a.y) * d) / 3
      }
    }
    if (n === 0 && previous) {
      // Overlapping fits share a knot. Carry the adjacent handle with it.
      const last = previous.data
      for (let axis = 0; axis < 2; axis++) {
        const target = last[last.length - 6 + axis]
        data[2 + axis] += target - data[axis]
        data[axis] = target
      }
    }
    const a = r(i),
      b = r(i + 1)
    data[k + 8] = a
    data[k + 9] = a + slope(r(i - 1), a, b) / 3
    data[k + 10] = b - slope(a, b, r(i + 2)) / 3
    data[k + 11] = b
    const pad = Math.max(a, b)
    for (let d = 0; d < 8; d += 2) {
      const x = data[k + d],
        y = data[k + d + 1]
      bounds.minX = Math.min(bounds.minX, x - pad)
      bounds.minY = Math.min(bounds.minY, y - pad)
      bounds.maxX = Math.max(bounds.maxX, x + pad)
      bounds.maxY = Math.max(bounds.maxY, y + pad)
    }
  }
  if (brush.tip === 'watercolour' && nibs) {
    const wash = layWash(data, nibs, first, previous?.wash?.phase ?? 0, final)
    return { ...bounds, data, wash }
  }
  return { ...bounds, data }
}

// Bound the live fit independently of stroke length. A prediction only
// extends the unfinished end and never enters a sealed block.
export class Trace {
  readonly points: Sample[] = []
  readonly fixed: Part[] = []
  prediction?: Sample
  readonly brush: Brush
  private readonly zoom: number
  private realTail?: Part
  private readonly nibs?: Nib[]
  private speed?: number
  constructor(brush: Brush, zoom: number) {
    this.brush = { ...brush }
    this.zoom = zoom
    if (brush.id !== undefined || brush.tip === 'watercolour') this.nibs = []
  }
  add(p: Sample) {
    this.realTail = undefined
    if (this.nibs) {
      const prev = this.points.at(-1)
      this.speed = speedAt(prev, p, this.zoom, this.speed)
      // The first measured speed applies to the whole first span. Assuming
      // zero at pointer-down would make sparse strokes start too dark.
      if (prev && this.nibs.length === 1 && this.speed !== undefined)
        this.nibs[0] = nib(this.brush, prev, this.speed)
      this.nibs.push(nib(this.brush, p, this.speed ?? 0))
    }
    this.points.push(p)
    const start = this.fixed.length * BLOCK
    if (this.points.length - 1 === start + BLOCK + OVERLAP) {
      this.fixed.push(
        fit(
          this.points,
          this.zoom,
          this.brush,
          start,
          start + BLOCK,
          this.nibs,
          false,
          this.fixed.at(-1),
        ),
      )
    }
  }
  tail(predicted = true) {
    const guess = predicted ? this.prediction : undefined
    // Pen-up often has exactly the same position as the last frame.
    if (!guess && this.realTail) return this.realTail
    const part = fit(
      this.points,
      this.zoom,
      this.brush,
      this.fixed.length * BLOCK,
      this.points.length - 1,
      this.nibs,
      true,
      this.fixed.at(-1),
      guess,
    )
    if (!guess) this.realTail = part
    return part
  }
  finish(): Path {
    return { brush: this.brush, parts: [...this.fixed, this.tail(false)] }
  }
}

// Maximal second derivative gives a screen-space chord error <= |B''|/(8 n²).
export function divisions(d: Float64Array, i: number, scale: number, tolerance = 0.1) {
  let peak = 0
  for (let j = 0; j < 2; j++) {
    const k = i + j * 2
    peak = Math.max(
      peak,
      Math.hypot(d[k] - 2 * d[k + 2] + d[k + 4], d[k + 1] - 2 * d[k + 3] + d[k + 5]) +
        Math.abs(d[i + 8 + j] - 2 * d[i + 9 + j] + d[i + 10 + j]),
    )
  }
  return clamp(Math.ceil(Math.sqrt((0.75 * peak * scale) / tolerance)), 1, 128)
}

export function hits(path: Path, p: Point, r: number) {
  const area = box(p.x - r, p.y - r, 2 * r, 2 * r)
  for (const part of path.parts) {
    if (!overlaps(part, area)) continue
    if (part.wash) {
      if (washHit(part.wash, p, r)) return true
      continue
    }
    const d = part.data
    for (let k = 0; k < d.length; k += STRIDE) {
      const count = divisions(d, k, 1, Math.min(r * 0.15, 0.35))
      let x = d[k],
        y = d[k + 1],
        w = d[k + 8]
      for (let j = 1; j <= count; j++) {
        const xx = cubic(d, k, 2, j / count),
          yy = cubic(d, k + 1, 2, j / count),
          ww = cubic(d, k + 8, 1, j / count)
        const dx = xx - x,
          dy = yy - y
        const t = clamp(((p.x - x) * dx + (p.y - y) * dy) / (dx * dx + dy * dy || 1), 0, 1)
        if ((p.x - x - t * dx) ** 2 + (p.y - y - t * dy) ** 2 <= (r + w + t * (ww - w)) ** 2)
          return true
        x = xx
        y = yy
        w = ww
      }
    }
  }
  return false
}
