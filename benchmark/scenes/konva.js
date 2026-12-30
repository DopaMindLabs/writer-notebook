import Konva from 'konva/lib/Core'
import { Image } from 'konva/lib/shapes/Image'
import { tiles, root, run, size } from './tiles'
Konva.autoDrawEnabled = false
const scene = new Konva.Stage({ width: size, height: size, container: root })
const layer = new Konva.Layer({ listening: false })
scene.add(layer)
for (const { x, y, image } of tiles) layer.add(new Image({ x, y, image }))
run((x, y, z) => {
  layer.position({ x, y })
  layer.scale({ x: z, y: z })
  layer.draw()
})
