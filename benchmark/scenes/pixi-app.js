import { Sprite, Texture, Application } from 'pixi.js'
import { tiles, root, run, size } from './tiles'
const app = new Application()
await app.init({ width: size, height: size, preference: 'webgl', autoStart: false })
const renderer = app.renderer
const scene = app.stage
root.append(renderer.canvas)
for (const { x, y, image } of tiles)
  scene.addChild(new Sprite({ texture: Texture.from(image), x, y }))
run((x, y, z) => {
  scene.position.set(x, y)
  scene.scale.set(z)
  renderer.render(scene)
})
