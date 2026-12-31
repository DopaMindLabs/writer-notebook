import { Board, bounds, type Item, type Edit } from './board.ts'
import { Trace, world, zoomAt, clamp, distance, width, height, type Point } from './ink.ts'
import { listen, type Gesture } from './input.ts'
import { objects } from './objects.ts'
import { openBoard } from './storage.ts'
import { Renderer } from './gl/renderer.ts'
import {
  btn,
  el,
  field,
  camera,
  prefs,
  setupTools,
  choose,
  tool,
  nib,
  remember,
  queueSave,
  toast,
  closePanels,
  type Tool,
} from './tools.ts'

const canvas = el('board') as HTMLCanvasElement
const gl = canvas.getContext('webgl2', {
  alpha: true,
  antialias: false,
  desynchronized: true,
  depth: false,
  stencil: false,
  preserveDrawingBuffer: true,
  premultipliedAlpha: true,
})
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
let renderer: Renderer | undefined, trace: Trace | undefined
let dirty = true,
  frame = 0,
  space = false
let floating: Item[] = []
const omitted = new Set<Item>()
function buttons() {
  const empty = board.tree.toJSON().minX === Infinity
  btn('clear').disabled = btn('export').disabled = empty
  btn('undo').disabled = !board.undoable
  btn('redo').disabled = !board.redoable
}
function draw() {
  frame = 0
  if (!renderer || gl?.isContextLost()) return
  if (dirty) {
    renderer.draw(camera, prefs.paper, omitted)
    const percent = camera.zoom === 0.125 ? '12.5' : Math.round(camera.zoom * 100)
    btn('actual').textContent = percent + '%'
    if (!floating.length) controls.show()
    dirty = false
  }
  if (trace) renderer.preview(trace)
  else if (floating.length) renderer.previewObjects(floating)
}
function request() {
  if (!frame) frame = requestAnimationFrame(draw)
}
function redraw() {
  dirty = true
  request()
}
function hide(items: Item[]) {
  renderer?.invalidate([...omitted, ...items])
  omitted.clear()
  for (const i of items) omitted.add(i)
  redraw()
}
function apply(change: Edit | undefined, fresh = false) {
  if (!change) return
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
  if (fresh && !dirty && renderer && !gl?.isContextLost()) renderer.append(change.after[0])
  else {
    renderer?.invalidate([...change.before, ...change.after])
    redraw()
  }
  buttons()
}
const controls = objects({
  board,
  images,
  edit: (before, after) => apply(board.edit(before, after)),
  hide,
  float(items) {
    floating = items
    request()
  },
  ready(item) {
    renderer?.invalidate([item])
    redraw()
  },
})
setupTools(controls.unselect, redraw)
buttons()
for (const item of board.tree.all()) void controls.load(item)

function error(text: string) {
  document.body.removeAttribute('data-ready')
  el('error').hidden = false
  el('error').querySelector('p')!.textContent = text
}
function resize() {
  if (!renderer || gl?.isContextLost()) return
  const w = canvas.clientWidth,
    h = canvas.clientHeight
  if (!w || !h) return
  renderer.resize(w, h)
  redraw()
}
function boot() {
  if (!gl) {
    error('WebGL 2 is unavailable. Open this board in a browser with hardware graphics enabled.')
    return
  }
  if (gl.isContextLost()) return
  try {
    renderer = new Renderer(gl, board, images)
    resize()
    cancelAnimationFrame(frame)
    draw()
    el('error').hidden = true
    document.body.dataset.ready = 'true'
  } catch (e) {
    console.error(e)
    renderer = undefined
    error('The graphics engine could not start. Close unused tabs and try again.')
  }
}
canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault()
  renderer = undefined
  input.finish()
  error('Waiting for the graphics device to reconnect. Your board is still in memory.')
})
canvas.addEventListener('webglcontextrestored', boot)
new ResizeObserver(resize).observe(canvas)
window.addEventListener('resize', resize)
btn('retry').onclick = () => {
  if (!failed && !pending) location.reload()
}

const xy = (e: PointerEvent) => ({ x: e.clientX, y: e.clientY })
const position = (e: PointerEvent) => world(camera, xy(e))
function moveBoard(e: PointerEvent): Gesture {
  const start = position(e)
  return {
    sample(p) {
      zoomAt(camera, start, xy(p), camera.zoom)
      redraw()
    },
    end() {
      remember()
    },
  }
}
function eraser(): Gesture {
  const cursor = el('rubber')
  let last: Point | undefined
  function erase(p: Point) {
    for (const s of board.at(p, 12 / camera.zoom)) {
      if (s.kind !== 'ink' || omitted.has(s)) continue
      omitted.add(s)
      renderer?.invalidate([s])
      redraw()
    }
  }
  return {
    sample(e) {
      cursor.hidden = false
      cursor.style.left = e.clientX + 'px'
      cursor.style.top = e.clientY + 'px'
      const p = position(e)
      if (!last) erase(p)
      else {
        const count = clamp(Math.ceil((distance(last, p) * camera.zoom) / 6), 1, 256)
        for (let i = 1; i <= count; i++)
          erase({
            x: last.x + ((p.x - last.x) * i) / count,
            y: last.y + ((p.y - last.y) * i) / count,
          })
      }
      last = p
    },
    end(cancel) {
      cursor.hidden = true
      const removed = [...omitted]
      if (!removed.length) return
      hide([])
      if (!cancel) apply(board.edit(removed, []))
    },
  }
}
function write(e: PointerEvent): Gesture {
  const g = (trace = new Trace(prefs.brushes[nib], camera.zoom))
  const points = g.points
  const pressure = e.pointerType === 'pen' && prefs.pressure && nib !== 'marker'
  let timer = 0,
    force = 0.5
  return {
    sample(event) {
      const p = position(event),
        prev = points.at(-1)
      const length = prev ? distance(p, prev) * camera.zoom : Infinity
      if (length < 0.15) return
      if (pressure && event.pressure > 0) force = clamp(event.pressure, 0.01, 1)
      const mix = 0.32 + 0.33 * Math.min(length / 5, 1)
      g.add({ ...p, p: prev ? prev.p + mix * (force - prev.p) : force })
    },
    preview(event) {
      clearTimeout(timer)
      g.prediction = undefined
      const a = points.at(-2),
        b = points.at(-1)
      const guess = event.pointerType === 'pen' ? event.getPredictedEvents?.()[0] : undefined
      if (guess && a && b) {
        const p = position(guess),
          len = distance(p, b),
          step = distance(b, a)
        const dx = p.x - b.x,
          dy = p.y - b.y
        if (len * camera.zoom > 0.25 && dx * (b.x - a.x) + dy * (b.y - a.y) > 0.8 * len * step) {
          const f = Math.min(
            1,
            8 / Math.max(1, guess.timeStamp - event.timeStamp),
            6 / (len * camera.zoom),
            (2 * step) / len,
          )
          g.prediction = { x: b.x + f * dx, y: b.y + f * dy, p: b.p }
          timer = window.setTimeout(() => {
            if (trace === g) {
              g.prediction = undefined
              request()
            }
          }, 34)
        }
      }
      // Draw first contact immediately. Batch further samples for one GPU
      // update per display frame without throwing away coalesced positions.
      if (points.length === 1 && !dirty) renderer?.preview(g)
      else request()
    },
    end(cancel) {
      clearTimeout(timer)
      trace = undefined
      if (cancel || !points.length) {
        renderer?.cancel()
        return
      }
      const path = g.finish()
      apply(board.edit([], [{ ...board.id(), ...bounds(path.parts), kind: 'ink', ...path }]), true)
    },
  }
}
const input = listen(canvas, {
  camera,
  start(e) {
    if (!renderer) return
    if (controls.editing) {
      controls.finishEditor()
      return
    }
    if (closePanels() && e.pointerType !== 'pen') return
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
      return moveBoard(e)
    if (tool === 'eraser' || (pen && (e.button === 5 || e.buttons & 32))) return eraser()
    if (tool === 'select') return controls.selectGesture(e)
    return write(e)
  },
  navigate() {
    closePanels()
    redraw()
  },
  save: queueSave,
})
function beforeEdit() {
  input.finish()
  controls.finishEditor()
  controls.unselect()
  closePanels()
}
btn('undo').onclick = () => {
  beforeEdit()
  apply(board.undo())
}
btn('redo').onclick = () => {
  beforeEdit()
  apply(board.redo())
}
btn('clear').onclick = () => {
  const label = btn('clear').querySelector('span')!
  if (label.textContent === 'Clear board') {
    label.textContent = 'Clear everything?'
    return
  }
  beforeEdit()
  apply(board.edit(board.tree.all(), []))
}
function zoom(factor: number) {
  input.finish()
  const p = { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 }
  zoomAt(camera, world(camera, p), p, factor)
  redraw()
  remember()
}
btn('actual').onclick = () => zoom(1)
btn('in').onclick = () => zoom(camera.zoom * Math.SQRT2)
btn('out').onclick = () => zoom(camera.zoom / Math.SQRT2)
btn('fit').onclick = () => {
  input.finish()
  const b = board.tree.toJSON(),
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
  redraw()
  remember()
}
btn('export').onclick = async () => {
  beforeEdit()
  try {
    await Promise.all(board.tree.all().map(controls.load))
    const out = renderer?.export(prefs.paper)
    if (!out) return
    out.toBlob((blob) => {
      out.width = out.height = 0
      if (!blob) {
        toast('Export failed')
        return
      }
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = 'Notebook-' + new Date().toISOString().slice(0, 10) + '.png'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 60000)
    })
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
}
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement || input.busy)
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
    controls.unselect()
    closePanels()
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
