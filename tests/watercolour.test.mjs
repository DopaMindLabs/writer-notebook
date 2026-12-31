import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  Trace,
  watercolour,
  defineBrush,
  defaultBrush,
  move,
  hits,
  box,
  bounds,
} from '@dopamindlabs/drawing-engine'

function trace(brush, points, zoom = 1) {
  const pen = new Trace(brush, zoom)
  for (const point of points) pen.add(point)
  return pen
}

test('brush recipes are immutable, portable values and validate before use', () => {
  const original = {
    ...watercolour,
    id: 'indigo',
    colour: '#352260',
    wetness: 0.93,
    pressureCurve: 1.75,
  }
  const preset = defineBrush(original)
  original.colour = '#aaaaaa'
  assert.equal(preset.colour, '#352260')
  assert.ok(Object.isFrozen(preset))
  assert.deepEqual(defineBrush(JSON.parse(JSON.stringify(preset))), preset)
  assert.deepEqual(defaultBrush('watercolour'), watercolour)
  assert.notEqual(preset.wetness, defineBrush({ tip: 'watercolour', id: 'indigo' }).wetness)
  for (const [key, value] of Object.entries({
    id: ' ',
    colour: 'red',
    tip: 'unknown',
    width: 0,
    opacity: 1.01,
    pressureCurve: 0,
    pressureResponse: -1,
    speedResponse: Infinity,
    tiltResponse: 2,
    flow: NaN,
    wetness: 1.2,
    granulation: -0.2,
    pooling: 2,
  })) {
    assert.throws(() => defineBrush({ ...watercolour, [key]: value }), undefined, key)
  }
  assert.throws(() => defineBrush({ id: 'p', tip: 'brush', flow: 0.7 }), /watercolour/)
})

test('custom dry tips have their own dynamics without allocating a wash', () => {
  for (const tip of ['brush', 'monoline', 'soft', 'charcoal']) {
    const brush = defineBrush({ id: 'thin', tip, width: 8, pressureResponse: 1, pressureCurve: 2 })
    const part = trace(brush, [
      { x: 0, y: 0, p: 0.3 },
      { x: 50, y: 0, p: 1 },
    ]).finish().parts[0]
    assert.equal(part.wash, undefined)
    assert.ok(part.data[8] < part.data[11])
  }
})

test('pressure, speed and tilt control footprint and pigment independently', () => {
  function first({ p = 0.5, time = 150, tiltX = 0, zoom = 1, options = {} } = {}) {
    const brush = defineBrush({ ...watercolour, ...options })
    return trace(
      brush,
      [
        { x: 0, y: 0, time: 0, p, tiltX },
        { x: 100 / zoom, y: 0, p, time, tiltX },
      ],
      zoom,
    )
      .finish()
      .parts[0].wash.dabs.slice(0, 6)
  }
  const light = first({ p: 0.1 }),
    heavy = first({ p: 0.9 })
  assert.ok(light[2] < heavy[2] && light[3] < heavy[3])
  assert.ok(first({ time: 500 })[3] > first({ time: 10 })[3])
  assert.deepEqual(first({ zoom: 0.125 }), first({ zoom: 8 }))
  const tilted = first({ tiltX: 52 })
  assert.ok(tilted[2] > first()[2] && tilted[4] > 0)
  assert.equal(first({ tiltX: -52 })[4], -tilted[4])
  const options = { pressureResponse: 0, speedResponse: 0, tiltResponse: 0 }
  assert.deepEqual(
    first({ options, p: 0.2, tiltX: 65, time: 20 }),
    first({ options, p: 0.7, time: 500 }),
  )
})

test('a timed line has the same pigment and spacing at 2 or 201 samples across sealed blocks', () => {
  function dabs(n) {
    const points = Array.from({ length: n + 1 }, (_, i) => ({
      x: (400 * i) / n,
      y: 0,
      p: 0.5,
      time: (800 * i) / n,
    }))
    const pen = trace(watercolour, points)
    if (n > 150) assert.ok(pen.fixed.length >= 2)
    pen.prediction = { x: 448, y: 5, p: 0.7 }
    assert.equal(pen.tail().wash.dabs.at(-6), 448)
    const data = pen.finish().parts.flatMap((part) => Array.from(part.wash.dabs))
    assert.equal(data.at(-6), 400)
    return data
  }
  const a = dabs(1),
    b = dabs(200)
  assert.equal(a.length, b.length)
  a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-8))
})

test('tilted dots use elliptical hit testing and resize without changing the source', () => {
  const path = trace(watercolour, [{ x: 0, y: 0, p: 0.5, tiltX: 70 }]).finish()
  const item = { kind: 'ink', id: 'dot', order: 0, ...path, ...bounds(path.parts) }
  const radius = item.parts[0].wash.dabs[2]
  assert.ok(hits(item, { x: radius * 0.85, y: 0 }, 0))
  assert.ok(!hits(item, { x: 0, y: radius * 0.85 }, 0))
  const result = move(item, item, box(100 - radius * 2, 200 - radius * 2, radius * 4, radius * 4))
  assert.ok(hits(result, { x: 100, y: 200 }, 0))
  assert.ok(!hits(result, { x: 0, y: 0 }, 0))
  assert.equal(result.parts[0].wash.dabs[2], radius * 2)
  assert.equal(item.parts[0].wash.dabs[2], radius)
})
