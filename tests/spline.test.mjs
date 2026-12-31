import test from 'node:test'
import assert from 'node:assert/strict'
import { smoothCurve } from '@dopamindlabs/drawing-engine'

test('the fit preserves dots, endpoints and deliberate corners', () => {
  const corner = [
    { x: 2, y: 4 },
    { x: 4, y: 13 },
    { x: 6, y: 4 },
  ]
  assert.deepEqual(smoothCurve([corner[0]], 1), [2, 4])
  assert.deepEqual(knots(smoothCurve(corner, 1)), corner)
  const rightAngle = [
    { x: 0, y: 0 },
    { x: 20, y: 0 },
    { x: 20, y: 20 },
  ]
  assert.deepEqual(smoothCurve(rightAngle, 1).slice(6, 8), [20, 0])
  const hook = [
    { x: 0, y: 0 },
    { x: 0, y: 5 },
    { x: 0, y: 0 },
  ]
  assert.deepEqual(smoothCurve(hook, 1).slice(6, 8), [0, 5])
})

function knots(curve) {
  return Array.from({ length: 1 + (curve.length - 2) / 6 }, (_, i) => ({
    x: curve[6 * i],
    y: curve[6 * i + 1],
  }))
}

function* samples(curve) {
  for (let k = 0; k < curve.length - 2; k += 6) {
    for (let i = 0; i <= 12; i++) {
      const t = i / 12,
        s = 1 - t
      const value = (j) =>
        s ** 3 * curve[j] +
        3 * s * s * t * curve[j + 2] +
        3 * s * t * t * curve[j + 4] +
        t ** 3 * curve[j + 6]
      yield { x: value(k), y: value(k + 1) }
    }
  }
}
function arc(radius, count, quantise = false) {
  const points = []
  for (let i = 0; i <= count; i++) {
    // Unequal spacing, with slower motion around the bottom of the loop.
    const u = i / count
    const a = Math.PI * (u - 0.5 + 0.09 * Math.sin(2 * Math.PI * u))
    const project = (n) => (quantise ? Math.round(radius * n) : radius * n)
    const x = project(Math.sin(a)),
      y = project(Math.cos(a))
    if (points.at(-1)?.x !== x || points.at(-1)?.y !== y) points.push({ x, y })
  }
  return points
}

test('fitting reduces wobble in whole-pixel samples at three speeds', () => {
  const radius = 45
  const error = (ps) =>
    Math.sqrt(ps.reduce((s, p) => s + (Math.hypot(p.x, p.y) - radius) ** 2, 0) / ps.length)
  for (const n of [230, 115, 58]) {
    const points = arc(radius, n, true)
    const raw = structuredClone(points)
    const curve = smoothCurve(points, 1)
    assert.ok(error(knots(curve)) < error(points) * 0.5)
    assert.deepEqual(points, raw)
    assert.deepEqual(curve.slice(0, 2), [-45, 0])
    assert.deepEqual(curve.slice(-2), [45, 0])
  }
})

test('tiny loops survive sparse sampling and use the same fit at every writing scale', () => {
  for (const n of [6, 12, 32]) {
    const points = arc(4, n)
    const reference = smoothCurve(points, 1)
    for (const z of [0.125, 8]) {
      const world = points.map((p) => ({ x: p.x / z - 2048, y: p.y / z + 1024 }))
      const actual = smoothCurve(world, z)
      for (let i = 0; i < actual.length; i++) {
        const screen = (actual[i] + (i % 2 === 0 ? 2048 : -1024)) * z
        assert.ok(Math.abs(screen - reference[i]) < 1e-8)
      }
      for (const { x, y } of samples(actual)) {
        assert.ok(Math.abs(Math.hypot(x + 2048, y - 1024) * z - 4) < 0.25)
      }
    }
  }
})

test('a large gap between short pen movements does not bow out beyond the ink', () => {
  const jump = [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
    { x: 301, y: 1 },
    { x: 302, y: 0 },
  ]
  const curve = smoothCurve(jump, 1)
  assert.ok(curve.every(Number.isFinite))
  for (let i = 1; i < curve.length; i += 2) assert.ok(curve[i] >= 0 && curve[i] <= 1)
})
