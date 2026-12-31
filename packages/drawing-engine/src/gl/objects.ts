import type { Item } from '../board.js'
import { width, height, clamp } from '../ink.js'
import { Device, pixels, rgb, type Target, type View } from './device.js'
type Decal = Extract<Item, { kind: 'note' | 'text' | 'image' }>
type Entry = { texture: WebGLTexture; level: number; area: number }
export const NOTE = 220,
  TEXT = 288
export const typeface = '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
export const fontSize = (note: boolean) => (note ? 19 : 22)

// Only glyphs are rasterised by the platform. Paper, ink, shapes, object
// composition and zooming stay in WebGL. Bound large image and text uploads.
function glyphs(item: Exclude<Decal, { kind: 'image' }>, level: number) {
  const note = item.kind === 'note',
    base = note ? NOTE : TEXT,
    pad = note ? 17 : 4,
    size = fontSize(note)
  const canvas = document.createElement('canvas')
  const scale = Math.min(level, 3072 / base, (3072 * width(item)) / height(item) / base)
  canvas.width = Math.max(1, Math.ceil(base * scale))
  canvas.height = Math.max(1, Math.ceil(((base * height(item)) / width(item)) * scale))
  const ctx = canvas.getContext('2d')!
  ctx.scale(scale, scale)
  ctx.font = '400 ' + size + 'px ' + typeface
  ctx.fillStyle = note ? '#282824' : item.colour
  ctx.textBaseline = 'middle'
  let y = pad + size * 0.66
  const line = (s: string) => {
    ctx.fillText(s, pad, y)
    y += size * 1.3
  }
  const fits = (s: string) => ctx.measureText(s).width <= base - 2 * pad
  for (const paragraph of item.text.split('\n')) {
    let row = ''
    for (const word of paragraph.split(/(\s+)/)) {
      if (!word) continue
      if (row && !fits(row + word)) {
        line(row.trimEnd())
        row = ''
      }
      if (!row && !word.trim()) continue
      if (fits(word)) row += word
      else
        for (const char of word) {
          if (!fits(row + char)) {
            line(row)
            row = ''
          }
          row += char
        }
    }
    line(row)
  }
  return canvas
}

export class Objects {
  // A drag creates new geometric bounds every frame. Reuse the same image
  // or glyph texture while its identity and raster scale stay unchanged.
  private cache = new Map<string, Entry>()
  private area = 0
  private dev: Device
  private images: WeakMap<ArrayBuffer, HTMLImageElement>
  constructor(dev: Device, images: WeakMap<ArrayBuffer, HTMLImageElement>) {
    this.dev = dev
    this.images = images
  }
  dispose() {
    for (const id of this.cache.keys()) this.evict(id)
  }
  private evict(id: string) {
    const hit = this.cache.get(id)!
    this.area -= hit.area
    this.dev.gl.deleteTexture(hit.texture)
    this.cache.delete(id)
  }
  forget(item: Item) {
    if (this.cache.has(item.id)) this.evict(item.id)
  }
  private get(item: Decal, v: View) {
    const level =
      item.kind === 'image'
        ? 0
        : clamp(
            2 **
              Math.ceil(Math.log2((width(item) * v.scale) / (item.kind === 'note' ? NOTE : TEXT))),
            1,
            8,
          )
    const old = this.cache.get(item.id)
    if (old) {
      if (old.level === level) {
        this.cache.delete(item.id)
        this.cache.set(item.id, old)
        return old.texture
      }
      this.evict(item.id)
    }
    const src = item.kind === 'image' ? this.images.get(item.bytes) : glyphs(item, level)
    if (!src) return
    const area = src.width * src.height
    while (this.cache.size && this.area + area > 8 * 1024 * 1024)
      this.evict(this.cache.keys().next().value!)
    const gl = this.dev.gl,
      texture = this.dev.texture()
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    this.cache.set(item.id, { texture, area, level })
    this.area += area
    if (src instanceof HTMLCanvasElement) src.width = src.height = 0
    return texture
  }
  draw(t: Target, v: View, item: Exclude<Item, { kind: 'ink' | 'arrow' | 'line' }>) {
    const dev = this.dev,
      gl = dev.gl
    const x = (item.minX - v.x) * v.scale,
      y = (item.minY - v.y) * v.scale,
      w = width(item) * v.scale,
      h = height(item) * v.scale
    const area = pixels(item, v, t, 0)
    if (width(area) <= 0 || height(area) <= 0) return
    if (item.kind !== 'text' && item.kind !== 'image') {
      dev.bind(t, area)
      dev.over()
      const u = dev.object()
      gl.uniform4f(u.rect, x, t.h - y - h, w, h)
      gl.uniform3f(u.colour, ...rgb(item.colour))
      gl.uniform1i(u.kind, { note: 0, box: 1, ellipse: 2, triangle: 3, diamond: 4 }[item.kind])
      const stroke = 'thickness' in item ? item.thickness : undefined
      const fill = 'fill' in item ? item.fill : undefined
      gl.uniform1f(
        u.thickness,
        stroke !== undefined ? stroke * v.scale : Math.max(1, Math.min(w, h) * 0.019),
      )
      gl.uniform1f(u.opacity, 'opacity' in item ? (item.opacity ?? 1) : 1)
      gl.uniform1f(
        u.fill,
        item.kind === 'note' || fill === 'solid' ? 1 : fill === 'tint' ? 0.22 : 0,
      )
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    if (item.kind === 'note' || item.kind === 'text' || item.kind === 'image') {
      const src = this.get(item, v)
      if (src) dev.picture(t, src, area, x, y, w, h, true)
    }
  }
}
