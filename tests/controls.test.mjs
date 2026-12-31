import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as controls from '@dopamindlabs/drawing-controls'
import * as ui from '@dopamindlabs/drawing-controls/ui'
import { createToolbar } from '@dopamindlabs/drawing-controls/toolbar'
import { createColourWheel } from '@dopamindlabs/drawing-controls/colour-wheel'
import { createZoomControls } from '@dopamindlabs/drawing-controls/zoom'

test('public entry points expose the same factories without a DOM', () => {
  for (const name of [
    'createToolbar',
    'createColourWheel',
    'createZoomControls',
    'createPaletteManager',
  ])
    assert.equal(ui[name], controls[name])
  assert.equal(createToolbar, controls.createToolbar)
  assert.equal(createZoomControls, controls.createZoomControls)
  assert.equal(createColourWheel, controls.createColourWheel)
  let count = 0
  const bar = createToolbar({
    tools: [
      'move',
      'resize',
      {
        id: 'share',
        label: 'Share',
        action() {
          count++
        },
      },
    ],
  })
  bar.activate('move')
  bar.activate('share')
  assert.equal(count, 1)
  assert.equal(bar.active, 'move')
  assert.throws(() => bar.activate('pen'), RangeError)
  assert.throws(() => createToolbar({ tools: ['move', 'move'] }))
  assert.throws(() => createToolbar({ tools: ['bad id'] }))
  bar.dispose()
})
test('silent host updates are bounded and independent', () => {
  const changed = () => assert.fail('silent update called onChange')
  const wheel = createColourWheel({ onChange: changed, colour: '#aca', width: 10, max: 16 })
  const other = createColourWheel({ colour: '#abe' })
  const stop = wheel.subscribe(changed)
  wheel.setColour('#039')
  wheel.configure({ max: 5 })
  assert.deepEqual(wheel.value, { colour: '#003399', width: 5, opacity: 1 })
  assert.throws(() => wheel.configure({ min: 10 }), RangeError)
  assert.throws(() => wheel.setColour('#abcd'), TypeError)
  wheel.value.width = 2
  assert.equal(wheel.value.width, 5)
  assert.equal(other.value.colour, '#aabbee')
  stop()
  const zoom = createZoomControls({ min: 0.01, max: 10, onChange: changed })
  zoom.setValue(20)
  assert.equal(zoom.value, 10)
  assert.throws(() => zoom.setValue(NaN), RangeError)
  assert.throws(() => createZoomControls({ step: 1 }), RangeError)
})
