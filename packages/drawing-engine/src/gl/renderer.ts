import type { BBox } from '../ink.js'
import { Board, type Item, type Paper, bounds } from '../board.js'
import {
  Trace,
  type Brush,
  type Camera,
  box,
  extend,
  empty,
  overlaps,
  width,
  height,
} from '../ink.js'
import { Device, type View, type Texture, type Target, whole, pixels } from './device.js'
import { WashBatch } from './wash.js'
import { Batch } from './batch.js'
import { Objects } from './objects.js'

const SIDE = 512,
  BORDER = 2,
  TEXELS = SIDE + 2 * BORDER
// 32 RGBA tiles use about 33 MiB, independent of document size.
const MAX_TILES = 32
type Tile = { bounds: BBox; target: Texture }
type Live = {
  trace: Trace
  samples: number
  predicted: boolean
  count: number
  tail: BBox
  bounds: BBox
}

export class Renderer {
  private readonly dev: Device
  private readonly batch: Batch
  private wash?: WashBatch
  private prefixWet = false
  private readonly objects: Objects
  private readonly board: Board
  private readonly tiles = new Map<string, Tile>()
  private screen: Target = { fb: null, w: 0, h: 0 }
  private scene!: Texture
  private prefix?: Texture
  private live?: Live
  private objectPreview?: BBox
  private view!: View
  private dpr = 1
  constructor(
    gl: WebGL2RenderingContext,
    board: Board,
    images: WeakMap<ArrayBuffer, HTMLImageElement>,
  ) {
    this.board = board
    this.dev = new Device(gl)
    this.batch = new Batch(this.dev)
    this.objects = new Objects(this.dev, images)
  }
  dispose() {
    this.live = undefined
    for (const tile of this.tiles.values()) this.dev.release(tile.target)
    this.tiles.clear()
    this.dev.release(this.scene)
    this.dev.release(this.prefix)
    this.wash?.dispose()
    this.batch.dispose()
    this.objects.dispose()
    this.dev.dispose()
  }
  resize(w: number, h: number) {
    const gl = this.dev.gl
    const limit = Math.min(
      gl.getParameter(gl.MAX_TEXTURE_SIZE),
      gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),
    )
    this.dpr = Math.min(devicePixelRatio || 1, 3, Math.sqrt(7e6 / (w * h)), limit / w, limit / h)
    const sw = Math.round(w * this.dpr),
      sh = Math.round(h * this.dpr)
    if (sw === this.screen.w && sh === this.screen.h) return
    gl.canvas.width = sw
    gl.canvas.height = sh
    this.screen = { w: gl.drawingBufferWidth, h: gl.drawingBufferHeight, fb: null }
    this.dev.release(this.scene)
    this.dev.release(this.prefix)
    this.prefix = undefined
    this.live = undefined
    this.scene = this.dev.target(this.screen.w, this.screen.h)
    const mw = Math.max(TEXELS, this.screen.w),
      mh = Math.max(TEXELS, this.screen.h)
    this.batch.resize(mw, mh)
    this.wash?.resize(mw, mh)
  }
  // The paint shader and two-channel mask only exist when a wash is used.
  prepareBrush(brush: Brush) {
    if (brush.tip !== 'watercolour') return this.batch
    if (!this.wash) {
      this.wash = new WashBatch(this.dev)
      this.wash.resize(Math.max(TEXELS, this.screen.w), Math.max(TEXELS, this.screen.h))
    }
    return this.wash
  }
  invalidate(items: Item[]) {
    for (const item of items) {
      this.objects.forget(item)
      for (const [key, tile] of this.tiles) {
        if (overlaps(tile.bounds, item)) {
          this.tiles.delete(key)
          this.dev.release(tile.target)
        }
      }
    }
  }
  private paper(t: Target, v: View, style: Paper) {
    const dev = this.dev,
      gl = dev.gl
    dev.bind(t)
    gl.disable(gl.BLEND)
    const u = dev.paper()
    const step = (style === 'lines' ? 34 : 24) * v.scale
    const interval = step * 2 ** Math.max(0, Math.ceil(Math.log2((14 * v.dpr) / step)))
    gl.uniform2f(u.size, t.w, t.h)
    gl.uniform1f(u.dpr, v.dpr)
    gl.uniform2f(u.origin, (-v.x * v.scale) % interval, (-v.y * v.scale) % interval)
    gl.uniform1f(u.spacing, interval)
    gl.uniform1i(u.style, ['blank', 'dots', 'lines', 'grid'].indexOf(style))
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  // Adjacent, opaque ink of the same colour shares one coverage pass.
  // Keep independent passes across colour, object and transparency boundaries.
  private render(t: Target, v: View, items: Item[], omit: Set<Item>) {
    let batch: Batch | WashBatch = this.batch
    let brush: Brush | undefined,
      area = empty()
    const flush = () => {
      if (!brush) return
      const dirty = pixels(area, v, t)
      const mask = batch.mask(t)
      this.dev.clear(mask, dirty)
      batch.paint(mask, dirty, v, brush)
      batch.apply(t, dirty, brush, v)
      brush = undefined
      area = empty()
    }
    for (const item of items) {
      if (omit.has(item)) continue
      if (!('parts' in item)) {
        flush()
        this.objects.draw(t, v, item)
        continue
      }
      if (
        brush &&
        (brush.opacity < 1 ||
          item.brush.opacity < 1 ||
          item.brush.colour !== brush.colour ||
          brush.tip !== item.brush.tip ||
          brush.tip === 'soft' ||
          brush.tip === 'watercolour' ||
          brush.tip === 'charcoal')
      )
        flush()
      brush = item.brush
      batch = this.prepareBrush(brush)
      extend(area, item)
      for (const part of item.parts) batch.add(part, v, t)
    }
    flush()
  }
  private tile(key: string, i: number, j: number, z: number, omit: Set<Item>) {
    let tile = this.tiles.get(key)
    if (tile) {
      this.tiles.delete(key)
      this.tiles.set(key, tile)
      return tile
    }
    const x = (i * SIDE - BORDER) / z,
      y = (j * SIDE - BORDER) / z
    const area = box(x, y, TEXELS / z, TEXELS / z)
    const visible = this.board.visible(area)
    if (!visible.length) return
    // Recycling the oldest target avoids new GPU allocations during a pinch.
    if (this.tiles.size >= MAX_TILES) {
      const oldest = this.tiles.keys().next().value!
      tile = this.tiles.get(oldest)!
      this.tiles.delete(oldest)
      tile.bounds = area
    } else tile = { bounds: area, target: this.dev.target(TEXELS, TEXELS) }
    this.dev.clear(tile.target)
    this.render(tile.target, { x, y, scale: z, dpr: this.dpr }, visible, omit)
    this.tiles.set(key, tile)
    return tile
  }
  draw(c: Camera, style: Paper, omit: Set<Item>) {
    this.live = undefined
    this.objectPreview = undefined
    const t = this.scene
    const v = (this.view = { x: c.x, y: c.y, scale: c.zoom * this.dpr, dpr: this.dpr })
    this.paper(t, v, style)
    // Cache at half-octave resolution levels. Gutter sampling keeps adjacent
    // tiles seamless during continuous fractional translation and scaling.
    const z = 2 ** (Math.round(2 * Math.log2(v.scale)) / 2),
      ratio = v.scale / z
    // If the screen contains more tiles than the cache, composite existing
    // ones first. A miss can then safely recycle an already displayed tile.
    type Cell = { key: string; i: number; j: number }
    const ready: Cell[] = [],
      missing: Cell[] = []
    for (let j = Math.floor((v.y * z) / SIDE); (j * SIDE) / z < v.y + t.h / v.scale; j++) {
      for (let i = Math.floor((v.x * z) / SIDE); (i * SIDE) / z < v.x + t.w / v.scale; i++) {
        const key = i + ':' + j + ':' + z
        const cells = this.tiles.has(key) ? ready : missing
        cells.push({ key, i, j })
      }
    }
    for (const { key, i, j } of ready.concat(missing)) {
      const x = ((i * SIDE) / z - v.x) * v.scale,
        y = ((j * SIDE) / z - v.y) * v.scale
      const tile = this.tile(key, i, j, z, omit)
      if (!tile) continue
      const dest = {
        minX: Math.max(0, Math.round(x)),
        minY: Math.max(0, Math.round(y)),
        maxX: Math.min(t.w, Math.round(x + SIDE * ratio)),
        maxY: Math.min(t.h, Math.round(y + SIDE * ratio)),
      }
      this.dev.picture(
        t,
        tile.target.texture,
        dest,
        x - BORDER * ratio,
        y - BORDER * ratio,
        TEXELS * ratio,
        TEXELS * ratio,
      )
    }
    this.dev.copy(t, this.screen, whole(t))
  }
  cancel() {
    if (!this.live) return
    this.dev.copy(this.scene, this.screen, pixels(this.live.bounds, this.view, this.screen))
    this.live = undefined
  }
  preview(trace: Trace) {
    const t = this.screen,
      dev = this.dev,
      batch = this.prepareBrush(trace.brush),
      v = this.view
    if (this.live?.trace !== trace) {
      this.cancel()
      this.live = { trace, samples: 0, predicted: false, count: 0, tail: empty(), bounds: empty() }
    }
    const live = this.live,
      tail = trace.tail()
    const dirty = extend(extend(empty(), tail), live.tail)
    // A sealed prefix has its own GPU mask. Only the changing
    // tip and any prediction need repainting, even on overlapping loops.
    while (live.count < trace.fixed.length) {
      const wet = trace.brush.tip === 'watercolour'
      if (!this.prefix || this.prefixWet !== wet) {
        dev.release(this.prefix)
        this.prefix = dev.target(t.w, t.h, wet ? 'wash' : true)
        this.prefixWet = wet
      }
      if (!live.count) dev.clear(this.prefix)
      const part = trace.fixed[live.count++]
      batch.add(part, v, t)
      batch.paint(this.prefix, pixels(part, v, t), v, trace.brush)
      extend(dirty, part)
      extend(live.bounds, part)
    }
    live.samples = trace.points.length
    live.predicted = !!trace.prediction
    live.tail = tail
    extend(live.bounds, tail)
    const region = pixels(dirty, v, t)
    if (width(region) <= 0 || height(region) <= 0) return
    const mask = batch.mask(t)
    if (live.count) dev.copy(this.prefix!, mask, region)
    else dev.clear(mask, region)
    batch.add(tail, v, t)
    batch.paint(mask, region, v, trace.brush)
    dev.copy(this.scene, t, region)
    batch.apply(t, region, trace.brush, v)
  }
  previewObjects(items: Item[]) {
    const next = bounds(items)
    const area = this.objectPreview ? extend(this.objectPreview, next) : next
    this.dev.copy(this.scene, this.screen, pixels(area, this.view, this.screen))
    this.objectPreview = next
    this.render(this.screen, this.view, items, new Set())
  }
  append(item: Item) {
    this.invalidate([item])
    const v = this.view,
      t = this.scene
    const live = this.live
    if (live && item.kind === 'ink' && item.brush === live.trace.brush) {
      // Commit the pixels already on screen in a single GPU blit. A lift
      // between frames or a prediction only requires repainting the tip.
      if (live.predicted || live.samples !== live.trace.points.length) {
        live.trace.prediction = undefined
        this.preview(live.trace)
      }
      this.dev.copy(this.screen, t, pixels(live.bounds, v, t))
      this.live = undefined
    } else {
      this.cancel()
      this.render(t, v, [item], new Set())
      this.dev.copy(t, this.screen, pixels(item, v, t))
    }
  }
  // The only GPU readback is a user-requested export. Render from vectors
  // in small blocks, independent of the current view and cached tile scale.
  export(style: Paper) {
    const all = bounds(this.board.all())
    if (!Number.isFinite(all.minX)) return
    const w = width(all) + 96,
      h = height(all) + 96
    const scale = Math.min(3, 4096 / Math.max(w, h), Math.sqrt(12e6 / (w * h)))
    const out = document.createElement('canvas')
    out.width = Math.ceil(w * scale)
    out.height = Math.ceil(h * scale)
    const ctx = out.getContext('2d')!
    const t = this.dev.target(SIDE, SIDE),
      gl = this.dev.gl
    const buf = new Uint8Array(SIDE * SIDE * 4)
    const image = ctx.createImageData(SIDE, SIDE)
    try {
      for (let y = 0; y < out.height; y += SIDE)
        for (let x = 0; x < out.width; x += SIDE) {
          const v = {
            x: all.minX - 48 + x / scale,
            y: all.minY - 48 + y / scale,
            scale,
            dpr: scale,
          }
          this.paper(t, v, style)
          this.render(
            t,
            v,
            this.board.visible(box(v.x, v.y, SIDE / scale, SIDE / scale)),
            new Set(),
          )
          this.dev.bind(t)
          gl.readPixels(0, 0, SIDE, SIDE, gl.RGBA, gl.UNSIGNED_BYTE, buf)
          const stride = SIDE * 4
          for (let row = 0; row < SIDE; row++)
            image.data.set(
              buf.subarray(row * stride, (row + 1) * stride),
              (SIDE - row - 1) * stride,
            )
          ctx.putImageData(image, x, y)
        }
    } finally {
      this.dev.release(t)
    }
    return out
  }
}
