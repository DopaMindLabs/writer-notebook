import type { BBox } from '../ink.js'
import { box, width, height, type Point } from '../ink.js'
import * as shader from './shaders.js'

type GL = WebGL2RenderingContext
export type Target = { w: number; h: number; fb: WebGLFramebuffer | null }
export type Texture = Target & { texture: WebGLTexture }
export type View = Point & { scale: number; dpr: number }
export const whole = (target: Target) => box(0, 0, target.w, target.h)
export function pixels(b: BBox, v: View, t: Target, pad = 2): BBox {
  return {
    minX: Math.max(0, Math.floor((b.minX - v.x) * v.scale) - pad),
    minY: Math.max(0, Math.floor((b.minY - v.y) * v.scale) - pad),
    maxX: Math.min(t.w, Math.ceil((b.maxX - v.x) * v.scale) + pad),
    maxY: Math.min(t.h, Math.ceil((b.maxY - v.y) * v.scale) + pad),
  }
}
export function rgb(colour: string) {
  const c = Number.parseInt(colour.slice(1), 16)
  return [(c >> 16) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255] as const
}
export function program(gl: GL, frag: string, vert = shader.triangle) {
  const p = gl.createProgram()!
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vert],
    [gl.FRAGMENT_SHADER, frag],
  ] as const) {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    gl.attachShader(p, s)
    gl.deleteShader(s)
  }
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    const logs = gl
      .getAttachedShaders(p)
      ?.map((s) => gl.getShaderInfoLog(s))
      .join(' ')
    throw Error('Shader error ' + gl.getProgramInfoLog(p) + ' ' + logs)
  }
  const u: Record<string, WebGLUniformLocation> = {}
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
    const name = gl.getActiveUniform(p, i)!.name
    u[name] = gl.getUniformLocation(p, name)!
  }
  return Object.assign(
    () => {
      gl.useProgram(p)
      return u
    },
    {
      dispose() {
        gl.deleteProgram(p)
      },
    },
  )
}
export class Device {
  readonly gl: GL
  readonly paper
  readonly object
  readonly image
  readonly mask
  readonly apply
  constructor(gl: GL) {
    this.gl = gl
    this.paper = program(gl, shader.paper)
    this.object = program(gl, shader.object)
    this.image = program(gl, shader.image)
    this.mask = program(gl, shader.strokeFragment, shader.strokeVertex)
    this.apply = program(gl, shader.apply)
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.DITHER)
    gl.enable(gl.SCISSOR_TEST)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  }
  dispose() {
    this.gl.useProgram(null)
    for (const shader of [this.paper, this.object, this.image, this.mask, this.apply])
      shader.dispose()
  }
  texture() {
    const gl = this.gl,
      texture = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return texture
  }
  target(w: number, h: number, mask: boolean | 'wash' = false): Texture {
    const gl = this.gl,
      texture = this.texture(),
      fb = gl.createFramebuffer()!
    gl.texStorage2D(gl.TEXTURE_2D, 1, mask === 'wash' ? gl.RG8 : mask ? gl.R8 : gl.RGBA8, w, h)
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
      throw Error('WebGL surface unavailable')
    gl.bindTexture(gl.TEXTURE_2D, null)
    return { w, h, texture, fb }
  }
  release(t?: Texture) {
    if (!t) return
    this.gl.deleteFramebuffer(t.fb)
    this.gl.deleteTexture(t.texture)
  }
  bind(t: Target, b = whole(t)) {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb)
    gl.viewport(0, 0, t.w, t.h)
    gl.scissor(b.minX, t.h - b.maxY, Math.max(0, width(b)), Math.max(0, height(b)))
  }
  clear(t: Target, b = whole(t)) {
    this.bind(t, b)
    this.gl.clearColor(0, 0, 0, 0)
    this.gl.clear(this.gl.COLOR_BUFFER_BIT)
  }
  over() {
    const gl = this.gl
    gl.enable(gl.BLEND)
    gl.blendEquation(gl.FUNC_ADD)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  }
  copy(from: Target, to: Target, b: BBox) {
    if (width(b) <= 0 || height(b) <= 0) return
    const gl = this.gl
    this.bind(to, b)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from.fb)
    gl.blitFramebuffer(
      b.minX,
      from.h - b.maxY,
      b.maxX,
      from.h - b.minY,
      b.minX,
      to.h - b.maxY,
      b.maxX,
      to.h - b.minY,
      gl.COLOR_BUFFER_BIT,
      gl.NEAREST,
    )
  }
  picture(
    t: Target,
    src: WebGLTexture,
    b: BBox,
    left: number,
    top: number,
    w: number,
    h: number,
    flip = false,
  ) {
    const gl = this.gl
    this.bind(t, b)
    this.over()
    const u = this.image()
    gl.bindTexture(gl.TEXTURE_2D, src)
    gl.uniform4f(u.rect, left, t.h - top - (flip ? 0 : h), w, flip ? -h : h)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.bindTexture(gl.TEXTURE_2D, null)
  }
}
