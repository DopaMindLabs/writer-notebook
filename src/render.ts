import type { BBox } from 'rbush'
import {
  bounds,
  SMOOTHING_WINDOW,
  type Camera,
  type Notebook,
  type Stroke,
  type Sample,
  type Paper,
} from './ink.ts'

type Ink = Pick<Stroke, 'points' | 'pen' | 'colour' | 'width'> & {
  prediction?: Sample
  stylus?: boolean
}
type Context = CanvasRenderingContext2D
const TAU = Math.PI * 2
// Limit each turn to about 26 degrees. The offset control point then stays
// within 1.03 nib radii, inside the bounds used by the tile index.
const MIN_ALIGNMENT = 0.9

function midpoint(a: Sample, b: Sample) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, p: (a.p + b.p) / 2 }
}

// Keep both edges as quadratic curves. A path cached at the smallest zoom
// can be displayed 64 times larger without magnifying straight line segments.
function outline(ink: Ink, start = 1, end = ink.points.length): Path2D {
  const { points, width, pen } = ink
  const path = new Path2D()
  const radius = (s: Sample) => width * 0.5 * (pen === 'marker' ? 1 : 0.32 + 1.36 * s.p)
  function cap(s: Sample) {
    const r = radius(s)
    path.moveTo(s.x + r, s.y)
    path.arc(s.x, s.y, r, 0, TAU)
    path.closePath()
  }

  function section(a: Sample, b: Sample, c: Sample, depth = 0) {
    const dx = b.x - a.x,
      dy = b.y - a.y
    const ex = c.x - b.x,
      ey = c.y - b.y
    const ab = Math.hypot(dx, dy),
      bc = Math.hypot(ex, ey)
    if (!ab && !bc) return cap(c)
    // Endpoint tangents give the offset direction on each side. The last
    // span ends at its control point, so it only has one nonzero tangent.
    let nx = ab ? dy / ab : ey / bc,
      ny = ab ? -dx / ab : -ex / bc
    let mx = bc ? ey / bc : nx,
      my = bc ? -ex / bc : ny
    let dot = nx * mx + ny * my
    if (dot < MIN_ALIGNMENT && depth < 6) {
      // Split a tight bend exactly, including its pressure curve. Bound the
      // recursion for a reversal where the tip comes to a complete stop.
      const left = midpoint(a, b),
        right = midpoint(b, c)
      const mid = midpoint(left, right)
      section(a, left, mid, depth + 1)
      section(mid, right, c, depth + 1)
      return
    }

    const ra = radius(a),
      rb = radius(b),
      rc = radius(c)
    // Avoid folding the inner edge over itself when the nib is wider than
    // the turn. Use a common normal here and round the join with the cap.
    const short = Math.min(ab, bc)
    if (dot < MIN_ALIGNMENT || (short > 0 && rb * rb * (1 - dot) > short * short * (1 + dot))) {
      const length = Math.hypot(c.x - a.x, c.y - a.y)
      if (!length) return cap(c)
      nx = mx = (c.y - a.y) / length
      ny = my = (a.x - c.x) / length
      dot = 1
      cap(a)
      cap(c)
    } else {
      // Neighbouring sections normally share an edge. Round only the
      // endpoints and reversals where the tangent vanishes.
      if (!ab) cap(a)
      if (!bc) cap(c)
    }
    // Intersect the offset tangents at each control point. All pieces wind
    // the same way and share one fill, even for translucent crossing strokes.
    const k = rb / (1 + dot)
    const ox = (nx + mx) * k,
      oy = (ny + my) * k
    path.moveTo(a.x + nx * ra, a.y + ny * ra)
    path.quadraticCurveTo(b.x + ox, b.y + oy, c.x + mx * rc, c.y + my * rc)
    path.lineTo(c.x - mx * rc, c.y - my * rc)
    path.quadraticCurveTo(b.x - ox, b.y - oy, a.x - nx * ra, a.y - ny * ra)
    path.closePath()
  }

  let prev = start === 1 ? points[0] : midpoint(points[start - 1], points[start])
  cap(prev)
  for (let i = start; i < end; i++) {
    const b = points[i]
    const next = i === points.length - 1 ? b : midpoint(b, points[i + 1])
    section(prev, b, next)
    prev = next
  }
  if (end < points.length) cap(prev)
  else if (ink.prediction) section(prev, ink.prediction, ink.prediction)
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
const PEN_CHUNK = 24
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
  // Only an opaque stylus stroke can settle on paper before the pen lifts.
  settledThrough: number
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
  private tip?: Context
  private tipX = 0
  private tipY = 0
  private usingTip = false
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
    this.tip?.canvas.remove()
    this.tip = undefined
    this.tipX = this.tipY = 0
    this.usingTip = false
    this.scale = scale
    for (const { canvas } of [this.sheet, this.live]) {
      canvas.width = width
      canvas.height = height
    }
    // On Retina screens a full-screen overlay can require a multi-megabyte
    // upload on every move. Keep the common case within one small surface.
    if (width * height > 4 * SIDE * SIDE) {
      const tip = document.createElement('canvas')
      tip.id = 'tip'
      tip.setAttribute('aria-hidden', 'true')
      tip.width = tip.height = SIDE
      tip.style.width = tip.style.height = SIDE / scale + 'px'
      this.tip = tip.getContext('2d') ?? undefined
      if (this.tip) this.live.canvas.before(tip)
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
      this.clearTip()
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
  private paintPaper(c: Camera, ink: Ink, path: Path2D) {
    const z = this.scale * c.zoom
    this.sheet.setTransform(z, 0, 0, z, -z * c.x, -z * c.y)
    paint(this.sheet, ink, path)
    this.sheet.resetTransform()
  }
  private clearTip() {
    if (!this.usingTip) return false
    this.tip!.clearRect(0, 0, SIDE, SIDE)
    this.usingTip = false
    return true
  }
  private positionTip(c: Camera, box: BBox) {
    if (!this.tip) return
    const { x, y, w, h } = pixels(box, c, this.scale * c.zoom)
    if (w > SIDE || h > SIDE) return
    if (x < this.tipX || y < this.tipY || x + w > this.tipX + SIDE || y + h > this.tipY + SIDE) {
      this.tipX = x - Math.floor((SIDE - w) / 2)
      this.tipY = y - Math.floor((SIDE - h) / 2)
      this.tip.canvas.style.transform = `translate3d(${this.tipX / this.scale}px, ${this.tipY / this.scale}px, 0)`
    }
    this.usingTip = true
    return this.tip
  }
  private previewPen(c: Camera, ink: Ink) {
    // Keep only the changing tip on the overlay. Finished opaque sections can
    // land directly on paper, even when the pen loops over the same location.
    // The sample shared with the next section must be past the smoothing window.
    const z = this.scale * c.zoom
    let start = 1 + (this.draft?.settledThrough ?? 0)
    while (start + PEN_CHUNK + SMOOTHING_WINDOW < ink.points.length) {
      this.paintPaper(c, ink, outline(ink, start, start + PEN_CHUNK))
      start += PEN_CHUNK
    }
    if (this.draft && !this.clearTip()) {
      const { x, y, w, h } = pixels(this.draft.tail, c, z)
      this.live.clearRect(x, y, w, h)
    }
    const tail = tipBox(ink, start)
    this.draft = {
      points: ink.points,
      prediction: ink.prediction,
      count: ink.points.length,
      settledThrough: start - 1,
      box: tail,
      tail,
      fixed: [],
    }
    const context = this.positionTip(c, tail) ?? this.live
    const dx = this.usingTip ? this.tipX : 0,
      dy = this.usingTip ? this.tipY : 0
    context.setTransform(z, 0, 0, z, -z * c.x - dx, -z * c.y - dy)
    paint(context, ink, outline(ink, start))
    context.resetTransform()
  }
  preview(c: Camera, ink?: Ink) {
    const ctx = this.live,
      z = this.scale * c.zoom
    if (this.draft && this.draft.points !== ink?.points) {
      const { x, y, w, h } = pixels(this.draft.box, c, z)
      if (!this.clearTip()) ctx.clearRect(x, y, w, h)
      this.draft = undefined
    }
    if (!ink?.points.length) return
    if (this.draft?.count === ink.points.length && this.draft.prediction === ink.prediction) return
    // A finger stroke may be cancelled by a pinch. A translucent nib must
    // composite as a single shape, including at a self-intersection.
    if (ink.stylus && ink.pen === 'pen') return this.previewPen(c, ink)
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
      settledThrough: 0,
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
    const draft = this.draft?.points === stroke.points ? this.draft : undefined
    if (draft?.settledThrough) {
      // Predictions stay on the transparent layer. Index the whole stroke,
      // but paint only the remaining real samples on lift.
      this.paintPaper(c, stroke, outline(stroke, draft.settledThrough + 1))
    } else {
      const fixed = draft?.fixed ?? []
      const path = outline(stroke, 1 + fixed.length * CHUNK)
      for (const part of fixed) path.addPath(part.path)
      this.paths.set(stroke, path)
      this.paintPaper(c, stroke, path)
    }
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
