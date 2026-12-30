import type { BBox } from 'rbush'
import { clamp, type Camera, type Notebook, type Stroke, type Sample, type Paper } from './ink.ts'

type Ink = Pick<Stroke, 'points' | 'pen' | 'colour' | 'width'>
type Context = CanvasRenderingContext2D
const TAU = Math.PI * 2

function midpoint(a: Sample, b: Sample) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, p: (a.p + b.p) / 2 }
}

// Join variable-width sections in a single fill so translucent ink never bands.
function outline(ink: Ink): Path2D {
  const { points, width, pen } = ink
  const path = new Path2D()
  let prev = points[0],
    radius = 0
  function dab(x: number, y: number, p: number) {
    const r = width * 0.5 * (pen === 'marker' ? 1 : 0.32 + 1.36 * p)
    const dx = x - prev.x,
      dy = y - prev.y,
      length = Math.hypot(dx, dy)
    if (radius && length > 0.0001) {
      const nx = dy / length,
        ny = -dx / length
      path.moveTo(prev.x + nx * radius, prev.y + ny * radius)
      path.lineTo(x + nx * r, y + ny * r)
      path.lineTo(x - nx * r, y - ny * r)
      path.lineTo(prev.x - nx * radius, prev.y - ny * radius)
      path.closePath()
    }
    path.moveTo(x + r, y)
    path.arc(x, y, r, 0, TAU)
    path.closePath()
    radius = r
    prev = { x, y, p }
  }
  dab(prev.x, prev.y, prev.p)
  for (let i = 1; i < points.length; i++) {
    const a = prev,
      b = points[i],
      c = i === points.length - 1 ? b : midpoint(b, points[i + 1])
    const steps = clamp(Math.ceil(Math.hypot(c.x - a.x, c.y - a.y) / 3), 1, 12)
    for (let j = 1; j <= steps; j++) {
      const t = j / steps,
        u = 1 - t
      dab(
        u * u * a.x + 2 * t * u * b.x + t * t * c.x,
        u * u * a.y + 2 * t * u * b.y + t * t * c.y,
        u * u * a.p + 2 * t * u * b.p + t * t * c.p,
      )
    }
  }
  return path
}

export function paint(ctx: Context, ink: Ink, path = outline(ink)) {
  ctx.fillStyle = ink.colour
  ctx.globalAlpha = ink.pen === 'marker' ? 0.4 : ink.pen === 'pencil' ? 0.68 : 1
  ctx.fill(path)
  ctx.globalAlpha = 1
}

function paper(ctx: Context, style: Paper, c: Camera, scale: number, w: number, h: number) {
  ctx.fillStyle = '#fbfaf6'
  ctx.fillRect(0, 0, w, h)
  if (style === 'plain') return
  const spacing = style === 'dots' ? 24 : 36
  const interval =
    spacing * c.zoom * 2 ** Math.max(0, Math.ceil(Math.log2(14 / (spacing * c.zoom))))
  const step = interval * scale
  const y0 = (((-c.y * c.zoom * scale) % step) + step) % step
  const x0 = (((-c.x * c.zoom * scale) % step) + step) % step
  const thick = Math.max(1, Math.round(scale * 0.7))
  ctx.fillStyle = style === 'dots' ? '#d3d2cb' : '#dfdfda'
  for (let y = y0; y < h; y += step) {
    if (style === 'lined') ctx.fillRect(0, Math.round(y), w, thick)
    else
      for (let x = x0; x < w; x += step) {
        ctx.beginPath()
        ctx.arc(x, y, scale, 0, TAU)
        ctx.fill()
      }
  }
}

const SIDE = 512,
  BLEED = 2
type Tile = BBox & { image: HTMLCanvasElement }
export class Sheet {
  private cache = new Map<string, Tile>()
  private paths = new WeakMap<Stroke, Path2D>()
  private scale = 1
  private sheet: Context
  private live: Context
  private book: Notebook
  constructor(sheet: HTMLCanvasElement, live: HTMLCanvasElement, book: Notebook) {
    this.sheet = sheet.getContext('2d', { alpha: false })!
    this.live = live.getContext('2d')!
    this.book = book
  }
  resize(w: number, h: number) {
    this.scale = Math.min(3, window.devicePixelRatio || 1, Math.sqrt(9e6 / (w * h)))
    for (const { canvas } of [this.sheet, this.live]) {
      canvas.width = Math.ceil(w * this.scale)
      canvas.height = Math.ceil(h * this.scale)
    }
  }
  invalidate(box: BBox) {
    for (const [key, t] of this.cache) {
      if (box.maxX >= t.minX && box.minX <= t.maxX && box.maxY >= t.minY && box.minY <= t.maxY)
        this.evict(key, t)
    }
  }
  private evict(key: string, t: Tile) {
    this.cache.delete(key)
    // Release backing stores immediately on WebKit.
    t.image.width = t.image.height = 0
  }
  private tile(ix: number, iy: number, level: number, omitted: Set<Stroke>) {
    const key = [ix, iy, level].join('/')
    const hit = this.cache.get(key)
    if (hit) {
      this.cache.delete(key)
      this.cache.set(key, hit)
      return hit.image
    }
    const box = {
      minX: (ix * SIDE - BLEED) / level,
      minY: (iy * SIDE - BLEED) / level,
      maxX: ((ix + 1) * SIDE + BLEED) / level,
      maxY: ((iy + 1) * SIDE + BLEED) / level,
    }
    const strokes = this.book.inBox(box)
    if (!strokes.length) return
    const image = document.createElement('canvas')
    image.width = image.height = SIDE + 2 * BLEED
    const ctx = image.getContext('2d')!
    ctx.setTransform(level, 0, 0, level, -ix * SIDE + BLEED, -iy * SIDE + BLEED)
    for (const s of strokes) {
      if (omitted.has(s)) continue
      let path = this.paths.get(s)
      if (!path) {
        path = outline(s)
        this.paths.set(s, path)
      }
      paint(ctx, s, path)
    }
    this.cache.set(key, { ...box, image })
    if (this.cache.size > 48) this.evict(...this.cache.entries().next().value!)
    return image
  }
  draw(c: Camera, style: Paper, omitted: Set<Stroke>) {
    const ctx = this.sheet,
      { width: w, height: h } = ctx.canvas
    paper(ctx, style, c, this.scale, w, h)
    // Select a discrete resolution while keeping tile positions continuous.
    const z = c.zoom * this.scale,
      level = 2 ** Math.round(Math.log2(z))
    const step = SIDE / level
    for (let iy = Math.floor(c.y / step); iy * step < c.y + h / z; iy++) {
      const top = Math.round((iy * step - c.y) * z)
      const bottom = Math.round(((iy + 1) * step - c.y) * z)
      for (let ix = Math.floor(c.x / step); ix * step < c.x + w / z; ix++) {
        const image = this.tile(ix, iy, level, omitted)
        if (!image) continue
        const left = Math.round((ix * step - c.x) * z)
        const right = Math.round(((ix + 1) * step - c.x) * z)
        ctx.drawImage(image, BLEED, BLEED, SIDE, SIDE, left, top, right - left, bottom - top)
      }
    }
  }
  preview(c: Camera, ink?: Ink) {
    const ctx = this.live,
      z = this.scale * c.zoom
    ctx.resetTransform()
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    if (!ink?.points.length) return
    ctx.setTransform(z, 0, 0, z, -z * c.x, -z * c.y)
    paint(ctx, ink)
  }
  export(style: Paper) {
    const { minX, minY, maxX, maxY } = this.book.index.toJSON() as BBox
    if (!Number.isFinite(minX)) return
    const w = maxX - minX + 96,
      h = maxY - minY + 96,
      z = Math.min(3, 4096 / Math.max(w, h), Math.sqrt(12e6 / (w * h)))
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(w * z)
    canvas.height = Math.ceil(h * z)
    const ctx = canvas.getContext('2d')!
    const c = { x: minX - 48, y: minY - 48, zoom: z }
    paper(ctx, style, c, 1, canvas.width, canvas.height)
    ctx.setTransform(z, 0, 0, z, -z * c.x, -z * c.y)
    for (const s of this.book.inBox({ minX, minY, maxX, maxY })) paint(ctx, s)
    return canvas
  }
}
