import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPaletteManager } from '@dopamindlabs/drawing-controls'

test('palette API isolates books, validates edits and round-trips through host storage', () => {
  const db = new Map()
  const storage = { getItem: (k) => db.get(k) ?? null, setItem: (k, v) => db.set(k, v) }
  const options = { storageKey: 'client:alice', storage }
  const a = createPaletteManager(options)
  const b = createPaletteManager({ storageKey: 'client:bob', storage })
  let events = 0
  const stop = a.subscribe(() => events++)
  assert.throws(() => a.remove(0))
  assert.throws(() => a.rename('System'))
  assert.throws(() => a.delete())
  assert.throws(() => a.select(-1))
  assert.throws(() => a.create('  ', '#abc'))
  assert.throws(() => a.create('earth', '#ccc'))
  assert.throws(() => a.save('#xxxxxx'))
  assert.equal(events, 0)
  a.create('Clouds', 'AbC')
  a.rename('Evening')
  assert.equal(a.save('004499'), true)
  assert.equal(a.save('#004499'), false)
  a.remove(0)
  const copy = a.palettes
  copy[a.index].colours.push('unexpected')
  assert.deepEqual(a.current, { name: 'Evening', colours: ['#004499'] })
  const loaded = createPaletteManager(options)
  assert.deepEqual(loaded.current, a.current)
  assert.equal(b.palettes.length + 1, a.palettes.length)
  assert.deepEqual([...db.keys()], ['client:alice'])
  stop()
  const previous = events
  a.delete()
  assert.equal(events, previous)
  assert.equal(a.current.name, 'Favourites')
  assert.deepEqual(createPaletteManager({ saved: loaded.serialise() }).current, loaded.current)
})

test('in-memory palettes still work when storage is denied', () => {
  const errors = []
  const book = createPaletteManager({
    storageKey: 'denied',
    storage: {
      getItem() {
        throw Error('read')
      },
      setItem() {
        throw Error('write')
      },
    },
    onStorageError: (e) => errors.push(e.message),
  })
  book.save('#844')
  assert.deepEqual(errors, ['read', 'write'])
  assert.deepEqual(book.current.colours, ['#884444'])
})

test('custom presets are copied, normalised and optional', () => {
  const presets = [{ name: 'Brand', colours: ['#FfF', 'ffffff', '001020'] }]
  const custom = createPaletteManager({ presets })
  presets[0].colours.splice(0)
  assert.deepEqual(custom.current.colours, ['#ffffff', '#001020'])
  assert.throws(() => createPaletteManager({ presets: [{ name: 'Brand', colours: ['xyz'] }] }))
  const empty = createPaletteManager({ presets: [], colour: '#cab' })
  assert.equal(empty.palettes.length, 1)
  empty.save()
  assert.deepEqual(empty.current, { name: 'Favourites', colours: ['#ccaabb'] })
})
