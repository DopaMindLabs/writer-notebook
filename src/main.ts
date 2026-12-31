import { createZoomControls } from '@dopamindlabs/drawing-controls/zoom'
import {
  Board,
  createDrawing,
  type Drawing,
  type Edit,
  height,
  width,
  zoomAt,
} from '@dopamindlabs/drawing-engine'
import { objects } from './objects.ts'
import { openBoard } from './storage.ts'
import {
  btn,
  el,
  field,
  camera,
  prefs,
  setupTools,
  choose,
  tool,
  remember,
  queueSave,
  toast,
  closePanels,
  pickingColour,
  type Tool,
} from './tools.ts'

const canvas = el('board') as HTMLCanvasElement
const images = new WeakMap<ArrayBuffer, HTMLImageElement>()
let storage: Awaited<ReturnType<typeof openBoard>> | undefined
let failed = false,
  pending = 0
function storageStatus() {
  el('storage').textContent = failed
    ? 'Not saved · Export a copy'
    : pending
      ? 'Saving…'
      : 'Saved on this device'
}
function saveError() {
  failed = true
  storageStatus()
  toast('Local saving is unavailable. Export before closing.', 0)
}
try {
  storage = await openBoard()
} catch {
  saveError()
}
const board = new Board(storage?.items ?? [])
let input: Drawing
let space = false
function buttons() {
  const empty = board.extent.minX === Infinity
  btn('clear').disabled = btn('export').disabled = empty
  btn('undo').disabled = !board.undoable
  btn('redo').disabled = !board.redoable
}
function onChange(change: Edit) {
  if (storage && !failed) {
    pending++
    storageStatus()
    storage
      .save(change)
      .catch(saveError)
      .finally(() => {
        pending--
        storageStatus()
      })
  }
  buttons()
}
const controls = objects({
  board,
  images,
  edit: (before, after) => input.edit(before, after),
  hide: (items) => input.hide(items),
  float: (items) => input.float(items),
})
buttons()
function error(text: string) {
  document.body.removeAttribute('data-ready')
  el('error').hidden = false
  el('error').querySelector('p')!.textContent = text
}
function ready() {
  el('error').hidden = true
  document.body.dataset.ready = 'true'
}
btn('retry').onclick = () => {
  if (!failed && !pending) location.reload()
}
function boot() {
  try {
    input = createDrawing(canvas, {
      board,
      images,
      camera,
      paper: prefs.paper,
      onChange,
      onRender(view, previewing) {
        if (zoomControls.value !== view.zoom) zoomControls.setValue(view.zoom)
        if (!previewing) controls.show()
      },
      onEraser(point, diameter) {
        const cursor = el('rubber')
        cursor.hidden = !point
        if (point) {
          cursor.style.width = cursor.style.height = diameter + 'px'
          cursor.style.left = point.x + 'px'
          cursor.style.top = point.y + 'px'
        }
      },
      onImageError() {
        toast('Unable to load an image')
      },
      onContext(state) {
        if (state === 'lost')
          error('Waiting for the graphics device to reconnect. Your board is still in memory.')
        else if (state === 'ready') ready()
        else error('The graphics engine could not restart. Close unused tabs and try again.')
      },
      onStart(e) {
        if (controls.editing) {
          controls.finishEditor()
          return false
        }
        const picking = pickingColour()
        if (closePanels() && !picking && e.pointerType !== 'pen') return false
        const pen = e.pointerType === 'pen'
        if (pen && prefs.auto && prefs.finger) {
          prefs.finger = false
          field('finger').checked = false
          queueSave()
        }
        if (
          space ||
          e.button === 1 ||
          tool === 'hand' ||
          (tool !== 'select' && e.pointerType === 'touch' && !prefs.finger)
        )
          return { tool: 'hand' }
        if (tool === 'eraser' || (pen && (e.button === 5 || e.buttons & 32)))
          return { tool: 'eraser', width: prefs.brushes.eraser.width }
        if (tool === 'select') return controls.selectGesture(e)
        // Use the active tool configured through the public engine API.
        return undefined
      },
      onNavigate: closePanels,
      onViewEnd: queueSave,
    })
    setupTools(input, controls.actions, controls.unselect)
    ready()
  } catch (e) {
    console.error(e)
    error('The WebGL 2 drawing engine could not start. Check hardware graphics and try again.')
  }
}
function beforeEdit() {
  input.finish()
  controls.finishEditor()
  controls.unselect()
  closePanels()
}
btn('undo').onclick = () => {
  beforeEdit()
  input.undo()
}
btn('redo').onclick = () => {
  beforeEdit()
  input.redo()
}
btn('clear').onclick = () => {
  const label = btn('clear').querySelector('span')!
  if (label.textContent === 'Clear board') {
    label.textContent = 'Clear everything?'
    return
  }
  beforeEdit()
  input.clear()
}
function zoom(factor: number) {
  input.zoomTo(factor)
  remember()
}
const zoomControls = createZoomControls({ value: camera.zoom, onChange: zoom, onFit: fitBoard })
zoomControls.mount(el('zoom'))
function fitBoard() {
  input.finish()
  const b = board.extent,
    top = el('dock').getBoundingClientRect().bottom + 24
  if (Number.isFinite(b.minX)) {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    const scale = Math.min(2, (w - 64) / width(b), (h - top - 90) / height(b))
    zoomAt(
      camera,
      { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 },
      { x: w / 2, y: (h + top - 90) / 2 },
      scale,
    )
  } else Object.assign(camera, { x: 0, y: 0, zoom: 1 })
  input.redraw()
  remember()
}
btn('export').onclick = async () => {
  beforeEdit()
  try {
    const blob = await input.exportPNG()
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'Notebook-' + new Date().toISOString().slice(0, 10) + '.png'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 60000)
  } catch {
    toast('Unable to export the board.')
  }
}
const shortcuts: Record<string, Tool> = {
  p: 'pen',
  b: 'pencil',
  m: 'marker',
  v: 'select',
  h: 'hand',
  e: 'eraser',
  w: 'watercolour',
  d: 'brush',
  l: 'line',
  r: 'box',
  o: 'ellipse',
  a: 'arrow',
}
window.addEventListener('keydown', (e) => {
  if (
    !input ||
    e.target instanceof HTMLTextAreaElement ||
    (e.composedPath()[0] as HTMLElement)?.matches?.('input,select') ||
    (e.code === 'Space' && (e.composedPath()[0] as HTMLElement)?.matches?.('button')) ||
    input.busy
  )
    return
  const k = e.key.toLowerCase()
  if (e.metaKey || e.ctrlKey) {
    if (k === 'z') {
      e.preventDefault()
      btn(e.shiftKey ? 'redo' : 'undo').click()
    }
    return
  }
  if (e.repeat) return
  if (k === 'escape') {
    if (!closePanels()) controls.unselect()
  }
  if (e.code === 'Space') {
    space = true
    e.preventDefault()
  }
  if ((k === 'backspace' || k === 'delete') && controls.selected) btn('remove').click()
  const key = shortcuts[k]
  if (key) {
    controls.unselect()
    choose(key)
  }
})
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space') space = false
})
window.addEventListener('blur', () => {
  space = false
})
function saveOpenEditor() {
  controls.finishEditor()
  remember()
}
window.addEventListener('pagehide', saveOpenEditor)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveOpenEditor()
})
boot()

const build = el('build')
const version = build.dataset.version!
build.textContent = 'Build ' + version.slice(0, 8)
btn('reload').onclick = () => {
  if (!failed && !pending && !input.busy) location.reload()
  else toast('Wait for your changes to save before reloading.')
}
if (
  import.meta.env.PROD &&
  window.isSecureContext &&
  location.protocol.startsWith('http') &&
  location.hostname !== 'tauri.localhost' &&
  'serviceWorker' in navigator
) {
  const sw = navigator.serviceWorker
  sw.addEventListener('message', (e) => {
    if (e.data?.type === 'release' && e.data.version !== version)
      btn('reload').textContent = 'Load update'
  })
  sw.register('/sw.js', { updateViaCache: 'none' })
    .then((registration) => {
      const check = () => {
        if (!document.hidden && navigator.onLine) registration.update().catch(() => {})
      }
      document.addEventListener('visibilitychange', check)
      window.addEventListener('online', check)
    })
    .catch(() => {
      if (navigator.onLine && !failed) toast('Offline mode unavailable')
    })
}
