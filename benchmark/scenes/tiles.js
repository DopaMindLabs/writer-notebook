import RBush from 'rbush'
const idx = new RBush()
export const size = 1024,
  root = document.querySelector('#view')
const t = 512
for (let n = 0; n < 4; n++) {
  let image = document.createElement('canvas'),
    x = (n % 2) * t,
    y = Math.floor(n / 2) * t
  image.width = image.height = t
  const c = image.getContext('2d')
  c.fillStyle = ['#ffe2ce', '#daeada', '#d2e6fa', '#f4e3fa'][n]
  c.fillRect(0, 0, t, t)
  c.translate(-x, -y)
  c.strokeStyle = '#4b4d7b'
  c.lineCap = 'round'
  c.lineWidth = 7
  for (let i = 0; i < 9; i++) {
    c.beginPath()
    c.moveTo(12, 117 * i + 16)
    c.bezierCurveTo(320, 117 * i + 280, 650, 117 * i - 120, 1010, 117 * i + 35)
    c.stroke()
  }
  idx.insert({ minX: x, minY: y, maxX: x + t, maxY: y + t, x, y, image })
}
export const tiles = idx.search({ minX: 0, minY: 0, maxX: size, maxY: size })
export function run(draw) {
  window.redraw = draw
  draw(0, 0, 1)
  document.documentElement.dataset.done = 'yes'
}
