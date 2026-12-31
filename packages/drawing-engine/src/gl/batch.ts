import type { BBox } from '../ink.js'
import { divisions, STRIDE, type Brush, type Part, width, height, overlaps, box } from '../ink.js'
import { Device, rgb, type Target, type Texture, type View } from './device.js'

// Bucket by the number of segments required on screen. A tight loop must
// not force every straight span in the same batch to use that density.
class Bucket {
  data = new Float32Array(13 * 256)
  used = 0
  push(d: Float64Array, k: number, view: View, steps: number) {
    if (this.used === this.data.length) {
      const grown = new Float32Array(this.used * 2)
      grown.set(this.data)
      this.data = grown
    }
    // Subtract in double precision before converting to GPU floats. This
    // keeps subpixel detail after a long pan across the infinite board.
    for (let n = 0; n < 8; n += 2) {
      this.data[this.used++] = d[k + n] - view.x
      this.data[this.used++] = d[k + n + 1] - view.y
    }
    for (let n = 8; n < STRIDE; n++) this.data[this.used++] = d[k + n]
    this.data[this.used++] = steps
  }
}

export class Batch {
  private device: Device
  private vao: WebGLVertexArrayObject
  private buffer: WebGLBuffer
  private capacity = 0
  private buckets = Array.from({ length: 8 }, () => new Bucket())
  private scratch?: Texture
  constructor(device: Device) {
    this.device = device
    const gl = device.gl
    this.vao = gl.createVertexArray()!
    this.buffer = gl.createBuffer()!
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer)
    for (let i = 0; i < 4; i++) {
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i, i === 3 ? 1 : 4, gl.FLOAT, false, 52, i * 16)
      gl.vertexAttribDivisor(i, 1)
    }
    gl.bindVertexArray(null)
  }
  dispose() {
    this.device.release(this.scratch)
    this.device.gl.deleteBuffer(this.buffer)
    this.device.gl.deleteVertexArray(this.vao)
  }
  resize(w: number, h: number) {
    this.device.release(this.scratch)
    this.scratch = this.device.target(w, h, true)
  }
  mask(t: Target): Texture {
    return { ...this.scratch!, w: t.w, h: t.h }
  }
  add(part: Part, v: View, t: Target) {
    const area = box(v.x - 2 / v.scale, v.y - 2 / v.scale, (t.w + 4) / v.scale, (t.h + 4) / v.scale)
    if (!overlaps(area, part)) return
    const d = part.data
    for (let k = 0; k < d.length; k += STRIDE) {
      const steps = divisions(d, k, v.scale)
      this.buckets[Math.ceil(Math.log2(steps))].push(d, k, v, steps)
    }
  }
  paint(t: Target, rect: BBox, v: View, brush: Brush) {
    const dev = this.device,
      gl = dev.gl
    dev.bind(t, rect)
    gl.enable(gl.BLEND)
    gl.blendEquation(gl.MAX)
    gl.blendFunc(gl.ONE, gl.ONE)
    const u = dev.mask()
    gl.uniform2f(u.size, t.w, t.h)
    gl.uniform1f(u.scale, v.scale)
    gl.uniform1i(u.tip, brush.tip === 'soft' ? 1 : brush.tip === 'charcoal' ? 2 : 0)
    if (brush.tip === 'charcoal') gl.uniform2f(u.grainOrigin, v.x % 512, v.y % 512)
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer)
    for (let i = 0; i < this.buckets.length; i++) {
      const bucket = this.buckets[i]
      if (!bucket.used) continue
      if (bucket.used > this.capacity) {
        this.capacity = bucket.data.length
        gl.bufferData(gl.ARRAY_BUFFER, this.capacity * 4, gl.DYNAMIC_DRAW)
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, bucket.data, 0, bucket.used)
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6 * (1 << i), bucket.used / 13)
      bucket.used = 0
    }
    gl.bindVertexArray(null)
  }
  apply(t: Target, rect: BBox, brush: Brush) {
    if (width(rect) <= 0 || height(rect) <= 0) return
    const dev = this.device,
      gl = dev.gl
    dev.bind(t, rect)
    dev.over()
    const u = dev.apply()
    gl.uniform4f(u.ink, ...rgb(brush.colour), brush.opacity)
    gl.bindTexture(gl.TEXTURE_2D, this.scratch!.texture)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.bindTexture(gl.TEXTURE_2D, null)
  }
}
