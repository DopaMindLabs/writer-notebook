import type { BBox } from './ink.js'
import { Trace, box, distance, empty, extend, type Path, type Point, type Brush } from './ink.js'

export const figureNames = {
  line: 'Line',
  arrow: 'Arrow',
  box: 'Rectangle',
  ellipse: 'Ellipse',
  triangle: 'Triangle',
  diamond: 'Diamond',
}
export type FigureKind = keyof typeof figureNames
export type Fill = 'none' | 'tint' | 'solid'
export type Shape = {
  kind: 'box' | 'ellipse' | 'triangle' | 'diamond'
  colour: string
  // Boards saved before the drawing palette use the original automatic width.
  thickness?: number
  opacity?: number
  fill?: Fill
}
export type Connector = Path & { kind: 'line' | 'arrow'; start: Point; end: Point }
export type Figure = (Connector | Shape) & BBox

export function isFigureKind(kind: string): kind is FigureKind {
  return Object.hasOwn(figureNames, kind)
}
export function isClosed(kind: string): kind is Shape['kind'] {
  return isFigureKind(kind) && kind !== 'line' && kind !== 'arrow'
}

// Lines and arrows share the pen's GPU coverage mask. Separate spans in
// one path avoid a dark spot where the arrowhead meets the shaft.
export function connector(
  kind: Connector['kind'],
  start: Point,
  end: Point,
  brush: Brush,
): Connector & BBox {
  const points = [start]
  if (kind === 'arrow') {
    const dx = end.x - start.x,
      dy = end.y - start.y
    const ratio = Math.min(0.32, (brush.width * 6) / Math.max(0.001, Math.hypot(dx, dy)))
    for (const side of [-1, 1])
      points.push({
        x: end.x - (dx + side * dy * 0.72) * ratio,
        y: end.y - (dy - side * dx * 0.72) * ratio,
      })
  }
  const bounds = empty()
  const parts = points.map((p) => {
    const line = new Trace(brush, 1)
    line.add({ ...p, p: 0.5 })
    line.add({ ...end, p: 0.5 })
    const part = line.tail()
    extend(bounds, part)
    return part
  })
  return { kind, start, end, brush: { ...brush }, parts, ...bounds }
}

export function snapEnd(origin: Point, p: Point): Point {
  const step = Math.PI / 4
  const angle = Math.round(Math.atan2(p.y - origin.y, p.x - origin.x) / step) * step
  const length = distance(origin, p)
  return { x: origin.x + Math.cos(angle) * length, y: origin.y + Math.sin(angle) * length }
}

// The user's first contact stays fixed, even when dragging up or left.
// Ignore very small movements in screen space, independent of board zoom.
export function figure(
  kind: FigureKind,
  origin: Point,
  p: Point,
  brush: Brush,
  fill: Fill,
  lock: boolean,
  zoom: number,
): Figure | undefined {
  if (distance(origin, p) * zoom < 4) return
  if (!isClosed(kind)) return connector(kind, origin, lock ? snapEnd(origin, p) : p, brush)
  let dx = p.x - origin.x,
    dy = p.y - origin.y
  if (lock) {
    const side = Math.max(Math.abs(dx), Math.abs(dy))
    dx = dx < 0 ? -side : side
    dy = dy < 0 ? -side : side
  }
  const w = Math.abs(dx),
    h = Math.abs(dy)
  if (Math.min(w, h) * zoom < 3) return
  return {
    ...box(origin.x + Math.min(0, dx), origin.y + Math.min(0, dy), w, h),
    kind,
    colour: brush.colour,
    thickness: brush.width,
    opacity: brush.opacity,
    fill,
  }
}

// Keep the empty corners of non-rectangular shapes available for selection.
export function contains(shape: Shape & BBox, p: Point, r: number) {
  const w = (shape.maxX - shape.minX) / 2,
    h = (shape.maxY - shape.minY) / 2
  const dx = Math.abs(p.x - shape.minX - w),
    dy = p.y - shape.minY
  const x = Math.max(0, dx - r) / w,
    y = Math.max(0, Math.abs(dy - h) - r) / h
  switch (shape.kind) {
    case 'ellipse':
      return x * x + y * y <= 1
    case 'diamond':
      return x + y <= 1
    case 'triangle':
      return x <= (dy + r) / (2 * h)
    default:
      return true
  }
}
