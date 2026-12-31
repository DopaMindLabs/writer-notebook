import { box, height, width, overlaps, type BBox, type Brush, type Part } from '../ink.js'
import { watercolour } from '../brushes.js'
import { DAB_SIZE, FLATTEN } from '../watercolour.js'
import { Device, program, rgb, type Target, type Texture, type View } from './device.js'

const vertex = `#version 300 es
precision highp float;
layout(location=0) in vec4 dab;
layout(location=1) in vec2 tilt;
uniform vec2 size;
uniform float scale;
out vec2 uv;
flat out float amount;
flat out float footprint;
void main(){
  int i=gl_VertexID;
  uv=vec2(i==1||i==3||i==5?1.:-1.,i==2||i==4||i==5?1.:-1.);
  float lean=length(tilt);
  vec2 u=lean>.001?tilt/lean:vec2(1.,0.);
  vec2 v=vec2(-u.y,u.x);
  float r=dab.z*scale;
  vec2 xy=dab.xy*scale+max(r,.85)*(u*uv.x+v*uv.y*(1.-${FLATTEN}*lean));
  amount=dab.w;
  footprint=min(1.,r/.85);
  gl_Position=vec4((2.*xy/size-1.)*vec2(1.,-1.),0.,1.);
}`

// Two optical depths accumulate independently. Red holds the pigment
// deposited by each pass, green the amount of wet paper under the nib.
const deposit = `#version 300 es
precision highp float;
in vec2 uv;
flat in float amount;
flat in float footprint;
uniform float flow;
out vec4 outPixel;
void main(){
  float weight=max(0.,1.-dot(uv,uv))*footprint;
  vec2 depth=vec2(.52*flow*amount*footprint,.39)*weight;
  outPixel=vec4(1.-exp(-depth),0.,1.);
}`

// Shade the wet area once, including across self-intersections. The
// height field is periodic in board space, with mipmaps for distant views.
const develop = `#version 300 es
precision highp float;
uniform highp sampler2D mask;
uniform highp sampler2D paperNoise;
uniform vec4 ink;
uniform vec3 material;
uniform vec2 origin;
uniform float scale;
uniform float targetHeight;
out vec4 outPixel;
void main(){
  vec2 water=texelFetch(mask,ivec2(gl_FragCoord.xy),0).rg;
  float wet=material.x,grain=material.y,pooling=material.z;
  vec2 xy=origin+vec2(gl_FragCoord.x,targetHeight-gl_FragCoord.y)/scale;
  vec2 plume=texture(paperNoise,xy/16384.).gb-.5;
  vec2 cloud=texture(paperNoise,(xy+plume*24.)/4096.).rg-.5;
  vec2 bloom=texture(paperNoise,(xy+cloud*5.)/1024.).gb-.5;
  vec2 grain1=texture(paperNoise,xy/256.).br-.5;
  vec2 grain2=texture(paperNoise,xy/64.).rg-.5;
  float disturbance=.24*cloud.x+.19*bloom.x+.095*grain1.x+.025*grain2.x;
  float level=water.g+disturbance*(.4+.49*wet);
  float edge=mix(.26,.17,wet)+.08*plume.x;
  float wash=smoothstep(edge-.055,edge+.07+.13*wet,level);
  float rim=1.-smoothstep(.0,.13+.06*wet,abs(level-edge-.13));
  float pigment=water.r/max(water.g,.22);
  float tooth=grain*(.23*grain1.y+.16*grain2.y+.13*bloom.y);
  float mottle=wet*(.91*plume.y+.36*cloud.y+.23*bloom.y-.21*disturbance);
  float opacity=mix(water.r,pigment*wash,.82);
  opacity*=1.+tooth+mottle;
  opacity*=1.-.24*wet+1.02*pooling*rim;
  // Roll off high pigment loads without clipping the paper texture.
  if(opacity>.78) opacity=1.-.22*exp((.78-opacity)/.22);
  float a=max(opacity,0.)*ink.a;
  outPixel=vec4(ink.rgb*a,a);
}`

export class WashBatch {
  private readonly device: Device
  private readonly stamp
  private readonly shade
  private readonly buffer: WebGLBuffer
  private readonly vao: WebGLVertexArrayObject
  private readonly noise: WebGLTexture
  private data = new Float32Array(256 * DAB_SIZE)
  private used = 0
  private capacity = 0
  private scratch?: Texture
  constructor(dev: Device) {
    this.device = dev
    const gl = dev.gl
    this.stamp = program(gl, deposit, vertex)
    this.shade = program(gl, develop)
    this.buffer = gl.createBuffer()!
    this.vao = gl.createVertexArray()!
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer)
    for (let i = 0; i < 2; i++) {
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i, i ? 2 : 4, gl.FLOAT, false, 4 * DAB_SIZE, i * 16)
      gl.vertexAttribDivisor(i, 1)
    }
    gl.bindVertexArray(null)
    this.noise = dev.texture()
    const data = new Uint8Array(256 * 256 * 3)
    let seed = 21387
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      data[i] = seed >>> 24
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, 256, 256, 0, gl.RGB, gl.UNSIGNED_BYTE, data)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.bindTexture(gl.TEXTURE_2D, null)
  }
  resize(w: number, h: number) {
    this.device.release(this.scratch)
    this.scratch = this.device.target(w, h, 'wash')
  }
  mask(t: Target): Texture {
    return { ...this.scratch!, w: t.w, h: t.h }
  }
  dispose() {
    this.device.release(this.scratch)
    this.stamp.dispose()
    this.shade.dispose()
    const gl = this.device.gl
    gl.deleteTexture(this.noise)
    gl.deleteVertexArray(this.vao)
    gl.deleteBuffer(this.buffer)
  }
  add(part: Part, v: View, t: Target) {
    const area = box(v.x - 2 / v.scale, v.y - 2 / v.scale, (t.w + 4) / v.scale, (t.h + 4) / v.scale)
    if (!part.wash || !overlaps(part, area)) return
    const d = part.wash.dabs
    for (let k = 0; k < d.length; k += DAB_SIZE) {
      const x = d[k],
        y = d[k + 1],
        r = d[k + 2]
      if (x + r < area.minX || x - r > area.maxX || y + r < area.minY || y - r > area.maxY) continue
      if (this.used === this.data.length) {
        const next = new Float32Array(this.used * 2)
        next.set(this.data)
        this.data = next
      }
      this.data[this.used++] = x - v.x
      this.data[this.used++] = y - v.y
      for (let j = 2; j < DAB_SIZE; j++) this.data[this.used++] = d[k + j]
    }
  }
  paint(t: Target, rect: BBox, v: View, brush: Brush) {
    if (!this.used) return
    const dev = this.device,
      gl = dev.gl
    dev.bind(t, rect)
    gl.enable(gl.BLEND)
    gl.blendEquation(gl.FUNC_ADD)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR)
    const u = this.stamp()
    gl.uniform2f(u.size, t.w, t.h)
    gl.uniform1f(u.scale, v.scale)
    gl.uniform1f(u.flow, brush.flow ?? watercolour.flow)
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer)
    if (this.used > this.capacity) {
      this.capacity = this.data.length
      gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW)
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.used)
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.used / DAB_SIZE)
    this.used = 0
    gl.bindVertexArray(null)
  }
  apply(t: Target, rect: BBox, brush: Brush, v: View) {
    if (width(rect) <= 0 || height(rect) <= 0) return
    const dev = this.device,
      gl = dev.gl
    dev.bind(t, rect)
    dev.over()
    const u = this.shade()
    gl.uniform4f(u.ink, ...rgb(brush.colour), brush.opacity)
    gl.uniform3f(
      u.material,
      brush.wetness ?? watercolour.wetness,
      brush.granulation ?? watercolour.granulation,
      brush.pooling ?? watercolour.pooling,
    )
    gl.uniform2f(u.origin, v.x % 16384, v.y % 16384)
    gl.uniform1f(u.scale, v.scale)
    gl.uniform1f(u.targetHeight, t.h)
    gl.uniform1i(u.paperNoise, 1)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.noise)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.scratch!.texture)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.bindTexture(gl.TEXTURE_2D, null)
  }
}
