import type { BBox } from 'rbush'
import {
  bounds,
  clamp,
  SMOOTHING_WINDOW,
  type Camera,
  type Notebook,
  type Stroke,
  type Sample,
  type Paper,
} from './ink.ts'

type Ink = Pick<Stroke, 'points' | 'pen' | 'colour' | 'width'> & { prediction?: Sample }
type Context = CanvasRenderingContext2D
const TAU = Math.PI * 2

function midpoint(a: Sample, b: Sample) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, p: (a.p + b.p) / 2 }
}

// Join variable-width sections in a single fill so translucent ink never bands.
function outline(ink: Ink, start = 1, end = ink.points.length): Path2D {
  const { points, width, pen } = ink
  const path = new Path2D()
  let prev = start === 1 ? points[0] : midpoint(points[start - 1], points[start]),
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
  for (let i = start; i < end; i++) {
    const a = prev,
      b = points[i],
      c = i === points.length - 1 ? b : midpoint(b, points[i + 1])
    // Subdivide bends more finely than straight runs, including small loops.
    const bend = Math.hypot(a.x - 2 * b.x + c.x, a.y - 2 * b.y + c.y)
    const steps = clamp(Math.ceil(Math.sqrt(bend / 0.4)), 1, 16)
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
  if (end === points.length && ink.prediction) {
    const { x, y, p } = ink.prediction
    dab(x, y, p)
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
const CHUNK = 16
function union(a: BBox, b: BBox): BBox {
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  }
}
function tipBox(ink: Ink, start: number) {
  const box = bounds(ink.points, ink.width, start - 1)
  return ink.prediction ? union(box, bounds([ink.prediction], ink.width)) : box
}
function overlaps(a: BBox, b: BBox) {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY
}
function pixels(box: BBox, c: Camera, z: number) {
  const x = Math.floor((box.minX - c.x) * z) - 2
  const y = Math.floor((box.minY - c.y) * z) - 2
  const w = Math.ceil((box.maxX - c.x) * z) + 2 - x
  const h = Math.ceil((box.maxY - c.y) * z) + 2 - y
  return { x, y, w, h }
}
type Preview = {
  points: Sample[]
  prediction?: Sample
  count: number
  box: BBox
  tail: BBox
  fixed: { box: BBox; path: Path2D }[]
}
type Tile = BBox & { image: HTMLCanvasElement; additions: Stroke[] }
export class Sheet {
  private cache = new Map<string, Tile>()
  private paths = new WeakMap<Stroke, Path2D>()
  private scale = 1
  private sheet: Context
  private live: Context
  private draft?: Preview
  private book: Notebook
  constructor(sheet: HTMLCanvasElement, live: HTMLCanvasElement, book: Notebook) {
    this.sheet = sheet.getContext('2d', { alpha: false })!
    this.live = live.getContext('2d')!
    this.book = book
  }
  resize(w: number, h: number) {
    const scale = Math.min(3, window.devicePixelRatio || 1, Math.sqrt(9e6 / (w * h)))
    const width = Math.ceil(w * scale),
      height = Math.ceil(h * scale)
    if (
      this.scale === scale &&
      this.live.canvas.width === width &&
      this.live.canvas.height === height
    )
      return false
    this.draft = undefined
    this.scale = scale
    for (const { canvas } of [this.sheet, this.live]) {
      canvas.width = width
      canvas.height = height
    }
    return true
  }
  invalidate(box: BBox) {
    for (const [key, t] of this.cache) {
      if (overlaps(box, t)) this.evict(key, t)
    }
  }
  private evict(key: string, t: Tile) {
    this.cache.delete(key)
    // Release backing stores immediately on WebKit.
    t.image.width = t.image.height = 0
  }
  private paintTile(ctx: Context, strokes: Stroke[], omitted: Set<Stroke>) {
    for (const s of strokes) {
      if (omitted.has(s)) continue
      let path = this.paths.get(s)
      if (!path) {
        path = outline(s)
        this.paths.set(s, path)
      }
      paint(ctx, s, path)
    }
  }
  private tile(ix: number, iy: number, level: number, omitted: Set<Stroke>) {
    const key = [ix, iy, level].join('/')
    const hit = this.cache.get(key)
    if (hit) {
      this.cache.delete(key)
      this.cache.set(key, hit)
      if (hit.additions.length) {
        this.paintTile(hit.image.getContext('2d')!, hit.additions, omitted)
        hit.additions.length = 0
      }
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
    this.paintTile(ctx, strokes, omitted)
    this.cache.set(key, { ...box, image, additions: [] })
    if (this.cache.size > 48) this.evict(...this.cache.entries().next().value!)
    return image
  }
  draw(c: Camera, style: Paper, omitted: Set<Stroke>) {
    if (this.draft) {
      this.live.clearRect(0, 0, this.live.canvas.width, this.live.canvas.height)
      this.draft = undefined
    }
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
    if (this.draft && this.draft.points !== ink?.points) {
      const { x, y, w, h } = pixels(this.draft.box, c, z)
      ctx.clearRect(x, y, w, h)
      this.draft = undefined
    }
    if (!ink?.points.length) return
    if (this.draft?.count === ink.points.length && this.draft.prediction === ink.prediction) return
    const { points, width } = ink
    const fixed = this.draft?.fixed ?? []
    let start = 1 + fixed.length * CHUNK
    const added = tipBox(ink, start)
    const changed = this.draft ? union(this.draft.tail, added) : added
    // Only the last samples can still change as new pen positions arrive.
    while (start + CHUNK + SMOOTHING_WINDOW < points.length) {
      const end = start + CHUNK
      fixed.push({ box: bounds(points, width, start - 1, end + 1), path: outline(ink, start, end) })
      start = end
    }
    this.draft = {
      points,
      prediction: ink.prediction,
      count: points.length,
      box: this.draft ? union(this.draft.box, added) : added,
      tail: tipBox(ink, start),
      fixed,
    }
    // Redraw just the changing region. Include earlier ink crossing that
    // rectangle in the same fill to keep a highlighter stroke translucent.
    const { x, y, w, h } = pixels(changed, c, z)
    const area = {
      minX: c.x + x / z,
      minY: c.y + y / z,
      maxX: c.x + (x + w) / z,
      maxY: c.y + (y + h) / z,
    }
    const path = outline(ink, start)
    for (const part of fixed) if (overlaps(part.box, area)) path.addPath(part.path)
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y, w, h)
    ctx.clip()
    ctx.clearRect(x, y, w, h)
    ctx.setTransform(z, 0, 0, z, -z * c.x, -z * c.y)
    paint(ctx, ink, path)
    ctx.restore()
  }
  append(c: Camera, stroke: Stroke) {
    // Reuse finished curves, including for the next tile rebuild. Copying
    // the live canvas here can force a full-resolution snapshot on WebKit.
    const fixed = this.draft?.points === stroke.points ? this.draft.fixed : []
    const path = outline(stroke, 1 + fixed.length * CHUNK)
    for (const part of fixed) path.addPath(part.path)
    this.paths.set(stroke, path)
    const z = this.scale * c.zoom
    this.sheet.setTransform(z, 0, 0, z, -z * c.x, -z * c.y)
    paint(this.sheet, stroke, path)
    this.sheet.resetTransform()
    this.preview(c)
    // Keep populated tiles for navigation. Only replay the additions on use.
    for (const tile of this.cache.values()) {
      if (overlaps(stroke, tile)) tile.additions.push(stroke)
    }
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
