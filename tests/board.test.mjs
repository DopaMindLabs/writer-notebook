import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  Trace,
  STRIDE,
  cubic,
  hits,
  zoomAt,
  world,
  box,
  divisions,
} from '@dopamindlabs/drawing-engine'
import { Board, bounds, move } from '@dopamindlabs/drawing-engine'

const pen = { colour: '#232725', width: 4, opacity: 1 }

test('sealed spans are continuous and never refitted or affected by prediction', () => {
  const trace = new Trace(pen, 0.125)
  for (let i = 0; i < 113; i++)
    trace.add({ x: i * 8, y: 8 * Math.round(15 * Math.sin(i / 15)), p: 0.25 })
  const first = structuredClone(trace.fixed[0])
  for (let i = 113; i < 1400; i++) {
    trace.add({
      x: i * 8,
      y: 8 * Math.round(15 * Math.sin(i / 15)),
      p: 0.25 + 0.2 * Math.sin(i / 5),
    })
    assert.ok(trace.points.length - trace.fixed.length * 64 <= 112)
  }
  const path = trace.finish()
  assert.deepEqual(path.parts[0], first)
  trace.prediction = { x: 18000, y: 700, p: 0.99 }
  assert.equal(trace.tail().data.at(-6), 18000)
  assert.deepEqual(trace.finish(), path)
  let spans = 0,
    prev
  for (const { data: d } of path.parts) {
    for (let j = 0; j < d.length; j += STRIDE) {
      if (prev) assert.deepEqual([d[j], d[j + 1], d[j + 8]], prev)
      const [a, b] = [d[j + 8], d[j + 11]]
      for (const t of [0.1, 0.45, 0.9]) {
        const r = cubic(d, j + 8, 1, t)
        assert.ok(r >= Math.min(a, b) - 1e-10 && r <= Math.max(a, b) + 1e-10)
      }
      prev = [d[j + 6], d[j + 7], b]
      spans++
    }
  }
  assert.equal(spans, 1399)
})
test('adaptive subdivision bounds the visible error in the curve and its pressure profile', () => {
  const trace = new Trace(pen, 0.125)
  for (let i = 0; i <= 30; i++) trace.add({ x: i * 10, y: 180 * Math.sin(i / 3), p: i % 2 })
  const d = trace.tail().data
  for (let k = 0; k < d.length; k += STRIDE) {
    const n = divisions(d, k, 16)
    assert.ok(n >= divisions(d, k, 0.25))
    for (let i = 0; i < n; i++) {
      const error = (index, step) =>
        cubic(d, index, step, (i + 0.5) / n) -
        0.5 * (cubic(d, index, step, i / n) + cubic(d, index, step, (i + 1) / n))
      assert.ok(
        (Math.hypot(error(k, 2), error(k + 1, 2)) + Math.abs(error(k + 8, 1))) * 16 <= 0.1 + 1e-8,
      )
    }
  }
})
test('a dot, a translated stroke and a card can share the same history and index', () => {
  const board = new Board([])
  const trace = new Trace(pen, 1)
  trace.add({ x: 10, y: 15, p: 0.5 })
  const path = trace.finish()
  const dot = { ...board.id(), ...bounds(path.parts), kind: 'ink', ...path }
  const card = { ...board.id(), ...box(3, 10, 7, 7), kind: 'note', text: 'Hi', colour: '#ffeb99' }
  board.edit([], [dot, card])
  assert.deepEqual(board.at({ x: 10, y: 15 }, 0.1), [card, dot])
  assert.equal(hits(dot, { x: 11.96, y: 16.96 }, 0.05), false)
  const placed = move(dot, dot, box(100, 200, 8, 8))
  board.edit([dot], [placed])
  assert.equal(placed.parts[0].data[8], 4)
  assert.deepEqual(board.at({ x: 104, y: 204 }, 0.1), [placed])
  assert.deepEqual(board.at({ x: 10, y: 15 }, 1), [card])
  board.undo()
  assert.deepEqual(board.at({ x: 10, y: 15 }, 1), [card, dot])
  board.redo()
  assert.deepEqual(board.at({ x: 104, y: 204 }, 0.1), [placed])
  board.undo()
  board.edit([card], [])
  assert.equal(board.redoable, false)
  assert.deepEqual(board.all(), [dot])
})
test('zoom keeps the world anchor under a moving pinch centre at both limits', () => {
  const camera = { x: -1e8, y: 1e8, zoom: 0.5 }
  const anchor = world(camera, { x: 13, y: 20 })
  const pointer = { x: 211, y: 299 }
  for (const [requested, actual] of [
    [0.0001, 0.125],
    [100, 8],
    [0.71, 0.71],
  ]) {
    zoomAt(camera, anchor, pointer, requested)
    assert.equal(camera.zoom, actual)
    assert.deepEqual(world(camera, pointer), anchor)
  }
})
