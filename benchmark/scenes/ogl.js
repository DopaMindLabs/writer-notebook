import { Renderer, Geometry, Texture, Program, Mesh, Transform } from 'ogl'
import { tiles, root, run, size } from './tiles'
const renderer = new Renderer({ width: size, height: size, webgl: 2, depth: false })
const gl = renderer.gl
root.append(gl.canvas)
const scene = new Transform()
const geometry = new Geometry(gl, {
  position: { size: 2, data: new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]) },
})
const vertex = `attribute vec2 position; uniform vec4 box; varying vec2 uv;
 void main(){ uv=position; vec2 p=position*box.zw+box.xy;gl_Position=vec4(p.x-1.,1.-p.y,0.,1.);}`
const fragment = `precision highp float; uniform sampler2D ink; varying vec2 uv;
 void main(){ gl_FragColor=texture2D(ink,uv); }`
const boxes = tiles.map(({ image }) => {
  const box = new Float32Array(4)
  const texture = new Texture(gl, { image, flipY: false, generateMipmaps: false })
  const program = new Program(gl, {
    vertex,
    fragment,
    cullFace: false,
    depthTest: false,
    uniforms: { ink: { value: texture }, box: { value: box } },
  })
  new Mesh(gl, { geometry, program, mode: gl.TRIANGLE_STRIP }).setParent(scene)
  return box
})
run((x, y, z) => {
  boxes.forEach((b, i) => {
    const a = tiles[i]
    b.set([
      ((x + a.x * z) * 2) / size,
      ((y + a.y * z) * 2) / size,
      (z * a.image.width * 2) / size,
      (z * a.image.height * 2) / size,
    ])
  })
  renderer.render({ scene, frustumCull: false })
})
