import { ArrowLeft, Eraser, Redo2, Trash2, Undo2, createIcons } from 'lucide'
import {
  Notebook,
  bounds,
  world,
  zoomAt,
  type Change,
  type Stroke,
  type Sample,
} from '../../src/ink.ts'
import { attachInput, type WritingSettings } from '../../src/input.ts'
import { Sheet } from '../../src/render.ts'
import { examples } from '../handwriting/trace.ts'
import { konvaSurface } from './konva.ts'
import { hitSamples, smoothCurve } from './curve.ts'

createIcons({ icons: { ArrowLeft, Eraser, Redo2, Trash2, Undo2 } })
const button = (id: string) => document.getElementById(id) as HTMLButtonElement
const engines = document.querySelectorAll<HTMLButtonElement>('[data-engine]')
const presets = document.querySelectorAll<HTMLButtonElement>('[data-zoom]')
const container = document.querySelector<HTMLDivElement>('#surface')!
const canvas = document.querySelector<HTMLCanvasElement>('#ink')!
const guide = document.getElementById('guide')!
const scale = document.getElementById('scale')!
const samples = document.getElementById('samples')!
guide
  .querySelector('path')!
  .setAttribute('d', examples.logic.strokes.map(([path]) => path).join(' '))

// Capture once with a constant nib. Changing views must never filter a
// filtered line or reinterpret a stroke at the current magnification.
const book = new Notebook()
const camera = { x: 0, y: 0, zoom: 1 }
const pen = { colour: '#242421', width: 2.25 }
const settings: WritingSettings = {
  tool: 'pen',
  nibs: { pen, pencil: pen, marker: pen },
  pressure: false,
  penOnly: false,
}
type Ink = Parameters<Sheet['preview']>[1]

function canvasSurface() {
  const paper = document.createElement('canvas'),
    live = document.createElement('canvas')
  paper.id = 'paper'
  live.id = 'live'
  container.append(paper, live)
  const sheet = new Sheet(paper, live, book)
  return {
    resize: () => sheet.resize(innerWidth, innerHeight),
    draw: (omitted: Set<Stroke>) => sheet.draw(camera, 'plain', omitted),
    preview: (ink?: Ink) => sheet.preview(camera, ink),
    append: (stroke: Stroke) => sheet.append(camera, stroke),
    invalidate: (stroke: Stroke) => sheet.invalidate(stroke),
    destroy() {
      for (const canvas of container.querySelectorAll('canvas')) canvas.width = canvas.height = 0
      container.replaceChildren()
    },
  }
}

type Capture = { raw: Sample[]; zoom: number; curve?: number[]; hits?: Sample[] }
const captures = new WeakMap<Stroke, Capture>()
let mode = 'smooth'
function present(stroke: Stroke) {
  const source = captures.get(stroke)!
  if (mode === 'smooth' && !source.curve) {
    source.curve = smoothCurve(source.raw, source.zoom)
    source.hits = hitSamples(source.curve)
  }
  // Keep the stroke identity for undo. Change only the geometry used to
  // locate visible ink for erasing and culling.
  const points = mode === 'smooth' ? source.hits! : source.raw
  if (stroke.points === points) return
  book.index.remove(stroke)
  Object.assign(stroke, { points }, bounds(points, stroke.width))
  book.index.insert(stroke)
}
let surface = newSurface()
function newSurface() {
  if (mode === 'canvas') return canvasSurface()
  const curveFor = (stroke: Stroke) => captures.get(stroke)!.curve!
  return konvaSurface(container, book, camera, mode === 'smooth' ? curveFor : undefined)
}
function invalidate(s: Stroke) {
  surface.invalidate?.(s)
}
let frame = 0
function redraw() {
  if (frame) cancelAnimationFrame(frame)
  frame = 0
  surface.draw(input.omitted)
  surface.preview(input.ink)
  for (const preset of presets)
    preset.setAttribute('aria-pressed', String(Number(preset.dataset.zoom) === camera.zoom))
  scale.hidden = Array.from(presets).some((p) => Number(p.dataset.zoom) === camera.zoom)
  scale.textContent = Math.round(camera.zoom * 100) + '%'
}
function refresh(sheet: boolean) {
  if (frame) return
  if (sheet) frame = requestAnimationFrame(redraw)
  else {
    if (input.ink) guide.hidden = true
    surface.preview(input.ink)
  }
}
function commit(change?: Change, fresh?: Stroke) {
  if (!change) return
  if (fresh) captures.set(fresh, { raw: fresh.points, zoom: camera.zoom })
  for (const stroke of change.add) present(stroke)
  if (fresh && !frame) surface.append(fresh)
  else {
    for (const s of change.remove) invalidate(s)
    for (const s of change.add) invalidate(s)
    refresh(true)
  }
  guide.hidden = true
  button('undo').disabled = !book.canUndo
  button('redo').disabled = !book.canRedo
  button('clear').disabled = !Number.isFinite(book.index.toJSON().minX)
  if (button('clear').disabled) samples.hidden = true
}
const input = attachInput({
  canvas,
  book,
  camera,
  settings,
  invalidate,
  refresh,
  commit,
  smoothPen: false,
  onPenStroke(points, skipped) {
    samples.textContent = `Last stroke · ${points} ${points === 1 ? 'point' : 'points'} · ${skipped} ${skipped === 1 ? 'repeat' : 'repeats'} skipped`
    samples.hidden = false
  },
  onStylus() {
    settings.penOnly = true
  },
  hidePanels: () => false,
  remember() {},
})

for (const engine of engines)
  engine.onclick = () => {
    if (engine.getAttribute('aria-pressed') === 'true') return
    input.finish()
    surface.destroy()
    mode = engine.dataset.engine!
    for (const stroke of book.index.all()) present(stroke)
    surface = newSurface()
    for (const b of engines) b.setAttribute('aria-pressed', String(b === engine))
    resize()
  }
for (const preset of presets)
  preset.onclick = () => {
    input.finish()
    const zoom = Number(preset.dataset.zoom)
    const centre = { x: innerWidth / 2, y: innerHeight / 2 }
    const anchor = world(camera, centre)
    // A 64x jump can put an entire word outside the viewport. Keep the
    // nearest visible ink on screen. Pinches still follow the fingers.
    let focus = anchor
    if (zoom > camera.zoom) {
      let best = Infinity
      const end = world(camera, { x: innerWidth, y: innerHeight })
      const box = { minX: camera.x, minY: camera.y, maxX: end.x, maxY: end.y }
      for (const stroke of book.index.search(box)) {
        // Keep the zoom anchor identical across views. A fractional shift
        // changes how the reference Canvas tiles line up on the pixel grid.
        for (const p of captures.get(stroke)!.raw) {
          if (p.x < box.minX || p.x > box.maxX || p.y < box.minY || p.y > box.maxY) continue
          const d = (p.x - anchor.x) ** 2 + (p.y - anchor.y) ** 2
          if (d < best) {
            best = d
            focus = p
          }
        }
      }
    }
    zoomAt(camera, focus, centre, zoom)
    redraw()
  }
button('undo').onclick = () => {
  input.finish()
  commit(book.undo())
}
button('redo').onclick = () => {
  input.finish()
  commit(book.redo())
}
button('erase').onclick = () => {
  input.finish()
  settings.tool = settings.tool === 'pen' ? 'eraser' : 'pen'
  button('erase').setAttribute('aria-pressed', String(settings.tool === 'eraser'))
}
button('clear').onclick = () => {
  input.finish()
  const remove = book.index.all()
  if (remove.length) commit(book.edit({ add: [], remove }))
  if (settings.tool === 'eraser') button('erase').click()
}
function resize() {
  surface.resize()
  redraw()
}
window.addEventListener('resize', resize)
resize()
document.body.dataset.ready = 'true'
