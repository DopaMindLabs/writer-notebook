import { Viewport } from 'pixi-viewport'
import { Sprite, Texture, WebGLRenderer } from 'pixi.js'
import { tiles, root, run, size } from './tiles'
const renderer = new WebGLRenderer()
await renderer.init({ width: size, height: size, skipExtensionImports: false })
const scene = new Viewport({
  screenWidth: size,
  screenHeight: size,
  events: renderer.events,
  noTicker: true,
})
  .pinch()
  .drag()
root.append(renderer.canvas)
for (const { x, y, image } of tiles)
  scene.addChild(new Sprite({ texture: Texture.from(image), x, y }))
run((x, y, z) => {
  scene.position.set(x, y)
  scene.scale.set(z)
  renderer.render(scene)
})
