import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ColourBook, favourites, hex, hsv, normalise } from '../src/colour.ts'
import { figure, contains } from '@dopamindlabs/drawing-engine'
import { Trace } from '@dopamindlabs/drawing-engine'
const brush = { colour: '#4040f2', width: 7, opacity: 0.67 }
test('colour picker round trips hex, hue and grey without drift', () => {
  for (const c of [
    '#000000',
    '#ff0000',
    '#00ff00',
    '#0000ff',
    '#7c8267',
    '#cccccc',
    '#ffffff',
    '#dde322',
  ]) {
    assert.equal(hex(hsv(c)), c)
  }
  assert.equal(normalise('F9A'), '#ff99aa')
  assert.equal(normalise('#AB1234'), '#ab1234')
  assert.equal(normalise('#badhex'), undefined)
})
test('swatches and named collections persist independently of built-in palettes', () => {
  const b = new ColourBook()
  assert.equal(b.save('#ca4412'), true)
  assert.equal(b.index, favourites)
  assert.equal(b.save('#ca4412'), false)
  assert.ok(b.name('Essentials', '#aa0000', false))
  assert.equal(b.name('  Sketches ', '#0aa321', false), undefined)
  b.save('#123123')
  b.name('Sunset', '#ff0000', true)
  const c = new ColourBook(b.serialise())
  assert.deepEqual(c.current, { name: 'Sunset', colours: ['#0aa321', '#123123'] })
  c.remove(0)
  assert.deepEqual(c.current.colours, ['#123123'])
  c.delete()
  assert.deepEqual(c.current.colours, ['#ca4412'])
  assert.equal(new ColourBook('broken').index, 0)
})
test('snapped geometry works in reverse directions and respects the screen-space threshold', () => {
  const p = { x: 120, y: 100 }
  const tri = figure('triangle', p, { x: 20, y: 80 }, brush, 'tint', true, 1)
  assert.deepEqual([tri.minX, tri.minY, tri.maxX, tri.maxY], [20, 0, 120, 100])
  assert.equal(contains(tri, { x: 30, y: 2 }, 1), false)
  assert.equal(contains(tri, { x: 70, y: 40 }, 1), true)
  const line = figure('line', p, { x: 3, y: 110 }, brush, 'none', true, 1)
  assert.ok(Math.abs(line.end.y - 100) < 1e-8)
  assert.equal(figure('diamond', p, { x: 122, y: 102 }, brush, 'solid', false, 0.125), undefined)
})
test('monoline holds a constant width and the brush pen has a pressure taper', () => {
  const path = (tip) => {
    const trace = new Trace({ ...brush, tip }, 1)
    trace.add({ x: 0, y: 0, p: 0.05 })
    trace.add({ x: 24, y: 12, p: 0.95 })
    return trace.tail().data
  }
  assert.equal(path('monoline')[8], path('monoline')[11])
  assert.ok(path('brush')[11] > path('brush')[8] * 8)
})
