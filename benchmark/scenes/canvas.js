import { tiles, root, run, size } from './tiles'
const canvas = document.createElement('canvas')
canvas.width = canvas.height = size
root.append(canvas)
const ctx = canvas.getContext('2d')
run((x, y, z) => {
  ctx.setTransform(z, 0, 0, z, x, y)
  for (const t of tiles) ctx.drawImage(t.image, t.x, t.y)
})
