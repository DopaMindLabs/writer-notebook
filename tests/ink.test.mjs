import test from 'node:test'
import assert from 'node:assert/strict'
import { Notebook, finish, smoothTail, touches, world, zoomAt } from '../src/ink.ts'

const line = (id = 1, x = -600) =>
  finish(id, 'pen', '#000', 3, [
    { x, y: 180, p: 0.3 },
    { x: x + 1500, y: 180, p: 0.9 },
  ])

test('a single stroke crosses negative and positive tiles, undo and redo once', () => {
  const book = new Notebook(),
    stroke = line()
  book.edit({ add: [stroke], remove: [] })
  for (const x of [-550, -12, 520]) {
    assert.deepEqual(book.inBox({ minX: x, minY: 145, maxX: x + 25, maxY: 210 }), [stroke])
  }
  book.undo()
  assert.equal(book.index.all().length, 0)
  book.redo()
  assert.equal(book.index.all().length, 1)
  assert.ok(touches(stroke, { x: 512, y: 180 }, 6))
  assert.ok(!touches(stroke, { x: 512, y: 205 }, 6))
})
test('restoring multiple erased strokes keeps paint order and a new edit drops redo', () => {
  const a = line(1),
    b = line(2),
    c = line(3)
  const book = new Notebook([b, c, a])
  book.edit({ add: [], remove: [b, a] })
  book.undo()
  assert.deepEqual(
    book.inBox(a).map((s) => s.id),
    [1, 2, 3],
  )
  book.edit({ add: [line(book.nextId++)], remove: [] })
  assert.equal(book.canRedo, false)
  assert.equal(book.index.all().length, 4)
})
test('pinching at a screen coordinate keeps its location fixed even at zoom limits', () => {
  const c = { x: -3456, y: 998, zoom: 0.5 }
  const pin = { x: 390, y: 155 },
    target = world(c, pin)
  for (const z of [0.01, 2, 400]) {
    zoomAt(c, target, pin, z)
    assert.deepEqual(world(c, pin), target)
    assert.ok(c.zoom >= 0.125 && c.zoom <= 8)
  }
})
test('a single dot can be found and erased', () => {
  const s = finish(1, 'marker', '#fc3', 20, [{ x: 80, y: 100, p: 0.7 }])
  assert.ok(touches(s, { x: 80, y: 107 }, 1))
  assert.ok(!touches(s, { x: 10, y: 107 }, 1))
})

test('pen smoothing damps subpixel wobble without moving the latest sample or sharp turns', () => {
  const points = []
  for (let x = 0; x < 60; x++) {
    const sample = { x, y: x % 2 ? 0.3 : -0.3, p: x % 2 ? 0.56 : 0.44 }
    points.push({ ...sample })
    smoothTail(points, 1)
    assert.deepEqual(points.at(-1), sample)
  }
  assert.deepEqual(points[0], { x: 0, y: -0.3, p: 0.44 })
  const middle = points.slice(6, -6)
  assert.ok(middle.every((p) => Math.abs(p.y) < 0.1 && Math.abs(p.p - 0.5) < 0.025))
  const v = [
    { x: 0, y: 0, p: 0.5 },
    { x: 2, y: 8, p: 0.9 },
    { x: 4, y: 0, p: 0.5 },
  ]
  smoothTail(v, 1)
  assert.deepEqual(v[1], { x: 2, y: 8, p: 0.9 })
})
