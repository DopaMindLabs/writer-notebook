import { performance } from 'node:perf_hooks'
import { Notebook, finish } from '../src/ink.ts'

// Repeatable stress test for the live notebook's spatial queries. Coordinates in paper units.
let seed = 71
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 2 ** 32
}
for (const count of [10000, 50000]) {
  const strokes = Array.from({ length: count }, (_, i) => {
    const x = random() * 20000 - 10000,
      y = random() * 20000 - 10000
    return finish(
      i,
      'pen',
      '#242421',
      2,
      Array.from({ length: 12 }, (_, k) => ({
        x: x + k * 6,
        y: y + Math.sin(k * 0.8) * 14,
        p: 0.5,
      })),
    )
  })
  const before = performance.now()
  const book = new Notebook(strokes)
  const buildMs = performance.now() - before
  const times = []
  let hits = 0
  for (let i = 0; i < 1100; i++) {
    const x = random() * 19000 - 9500,
      y = random() * 19000 - 9500
    const box = { minX: x, minY: y, maxX: x + 512, maxY: y + 512 }
    const start = performance.now()
    const result = book.inBox(box)
    const duration = performance.now() - start
    if (i < 100) continue
    hits += result.length
    times.push(duration)
  }
  times.sort((a, b) => a - b)
  console.log(
    count,
    'strokes | index build',
    buildMs.toFixed(1),
    'ms | mean hits',
    hits / times.length,
    '| median',
    times[499].toFixed(4),
    'ms | p95',
    times[949].toFixed(4),
    'ms',
  )
}
