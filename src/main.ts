import {
  createIcons,
  PenTool,
  Pencil,
  Highlighter,
  Eraser,
  Hand,
  Undo2,
  Redo2,
  Ellipsis,
  PanelLeftClose,
  PanelLeftOpen,
  Trash2,
  Download,
  Plus,
  Minus,
  Scan,
  X,
} from 'lucide'
import {
  Notebook,
  zoomAt,
  world,
  clamp,
  type Tool,
  type Pen,
  type Paper,
  type Camera,
  type Change,
  type Stroke,
} from './ink.ts'
import { attachInput, type WritingSettings } from './input.ts'
import { Sheet } from './render.ts'
import { openNotebook, save } from './store.ts'

const icons = {
  PenTool,
  Pencil,
  Highlighter,
  Eraser,
  Hand,
  Undo2,
  Redo2,
  Ellipsis,
  PanelLeftClose,
  PanelLeftOpen,
  Trash2,
  Download,
  Plus,
  Minus,
  Scan,
  X,
}
createIcons({ icons })
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const button = (id: string) => el<HTMLButtonElement>(id)
const field = (id: string) => el<HTMLInputElement>(id)
const all = (selector: string) => document.querySelectorAll<HTMLButtonElement>(selector)
const canvas = el<HTMLCanvasElement>('ink')
const palette = el('palette'),
  menu = el('menu')
const names = { pen: 'Pen', pencil: 'Pencil', marker: 'Highlighter' }
const colours = [
  ['Ink', '#242421'],
  ['Graphite', '#747570'],
  ['Ocean', '#235fab'],
  ['Pine', '#227659'],
  ['Brick', '#ae3a31'],
  ['Grape', '#79489c'],
  ['Rose', '#d8447f'],
  ['Sky', '#45b5d8'],
  ['Mint', '#52c99d'],
  ['Sun', '#ffcc15'],
]

type Preferences = WritingSettings & {
  camera: Camera
  style: Paper
  folded: boolean
  autoPen: boolean
}
function preferences(): Preferences {
  const defaults: Preferences = {
    tool: 'pen',
    pressure: true,
    penOnly: false,
    folded: false,
    autoPen: true,
    style: 'lined',
    camera: { x: 0, y: 0, zoom: 1 },
    nibs: {
      pen: { colour: '#242421', width: 2.25 },
      pencil: { colour: '#242421', width: 1.5 },
      marker: { colour: '#ffcc15', width: 18 },
    },
  }
  try {
    const saved = JSON.parse(localStorage.getItem('notebook-v1') ?? 'null')
    if (saved?.nibs?.pen && saved.camera?.zoom >= 0.125 && saved.camera.zoom <= 8) {
      return { ...defaults, ...saved, tool: 'pen' }
    }
  } catch {
    /* Drawing is still available with storage disabled. */
  }
  return defaults
}
const settings = preferences()
const camera = settings.camera
let nib: Pen = 'pen'
let messageTimer = 0
function notice(text: string, duration = 1600) {
  clearTimeout(messageTimer)
  el('message').textContent = text
  el('message').hidden = false
  if (duration) messageTimer = window.setTimeout(() => (el('message').hidden = true), duration)
}
function remember() {
  try {
    localStorage.setItem('notebook-v1', JSON.stringify(settings))
  } catch {
    /* Ink is stored independently. */
  }
}
let db: IDBDatabase | undefined
let book = new Notebook()
let failed = false
function failedSave() {
  failed = true
  el('status').textContent = 'Not saved • Export to keep a copy'
  notice('Local save unavailable. Export your writing before closing.', 0)
}
try {
  const loaded = await openNotebook()
  db = loaded.db
  book = new Notebook(loaded.strokes)
} catch {
  failedSave()
}

const sheet = new Sheet(el<HTMLCanvasElement>('paper'), canvas, book)
const zoomHint = el('zoom-hint')
let zoomTimer = 0
let frame = 0
function refresh(redraw = true) {
  if (frame) return
  // Ink can go straight to the transparent layer during the input event.
  if (!redraw) {
    sheet.preview(camera, input.ink)
    return
  }
  frame = requestAnimationFrame(() => {
    frame = 0
    sheet.draw(camera, settings.style, input.omitted)
    sheet.preview(camera, input.ink)
    if (!document.body.dataset.ready) document.body.dataset.ready = 'true'
    const percent = Math.round(camera.zoom * 100) + '%'
    if (button('zoom').textContent !== percent) {
      button('zoom').textContent = percent
      if (menu.hidden && el('message').hidden) {
        zoomHint.textContent = percent
        zoomHint.hidden = false
        clearTimeout(zoomTimer)
        zoomTimer = window.setTimeout(() => (zoomHint.hidden = true), 750)
      }
    }
  })
}
function updateButtons() {
  const empty = !Number.isFinite(book.index.toJSON().minX)
  function disable(id: string, value: boolean) {
    const b = button(id)
    if (b.disabled !== value) b.disabled = value
  }
  disable('undo', !book.canUndo)
  disable('redo', !book.canRedo)
  disable('clear', empty)
  disable('export', empty)
}
let pending = 0
function showSaveStatus() {
  if (!menu.hidden && !failed)
    el('status').textContent = pending ? 'Saving…' : 'Saved on this device'
}
function commit(change?: Change, freshInk?: Stroke) {
  if (!change) return
  // A new topmost stroke can be composited in place. Edits which change
  // stacking order, or a pending camera change, need the tiled renderer.
  if (freshInk && !frame) sheet.append(camera, freshInk)
  else {
    for (const s of change.remove) sheet.invalidate(s)
    for (const s of change.add) sheet.invalidate(s)
    refresh()
  }
  if (db) {
    pending++
    if (pending === 1) showSaveStatus()
    save(db, change)
      .catch(failedSave)
      .finally(() => {
        pending--
        if (!pending) showSaveStatus()
      })
  }
  updateButtons()
}

function closePanels() {
  const wasOpen = !palette.hidden || !menu.hidden
  if (!wasOpen) return false
  palette.hidden = menu.hidden = true
  for (const b of all('[aria-controls]')) b.setAttribute('aria-expanded', 'false')
  if (button('clear').textContent === 'Clear all writing?') resetClear()
  return wasOpen
}
function toggle(panel: HTMLElement, trigger: HTMLElement) {
  const show = panel.hidden
  closePanels()
  if (show) {
    panel.hidden = false
    trigger.setAttribute('aria-expanded', 'true')
    if (panel === palette) updatePalette()
    if (panel === menu) showSaveStatus()
  }
}

const input = attachInput({
  canvas,
  book,
  camera,
  settings,
  commit,
  refresh,
  hidePanels: closePanels,
  remember,
  invalidate: (s) => sheet.invalidate(s),
  onStylus() {
    if (settings.autoPen) {
      settings.penOnly = true
      field('pen-only').checked = true
      remember()
    }
  },
})
function resize() {
  if (sheet.resize(canvas.clientWidth || innerWidth, canvas.clientHeight || innerHeight)) refresh()
}
new ResizeObserver(resize).observe(canvas)
window.addEventListener('resize', resize)
window.addEventListener('pagehide', () => {
  input.finish()
  remember()
})

function choose(tool: Tool) {
  if (input.busy) return
  const repeat = settings.tool === tool
  if (tool === 'pen' || tool === 'pencil' || tool === 'marker') nib = tool
  if (repeat && tool === nib) {
    toggle(palette, button('swatch'))
    return
  }
  closePanels()
  settings.tool = tool
  canvas.classList.toggle('move', tool === 'hand')
  for (const b of all('[data-tool]'))
    b.setAttribute('aria-pressed', String(b.dataset.tool === tool))
  updatePalette()
}
function updatePalette() {
  const ink = settings.nibs[nib]
  el('toolName').textContent = names[nib]
  const slider = field('width')
  slider.min = nib === 'marker' ? '5' : '0.5'
  slider.max = nib === 'marker' ? '32' : '10'
  slider.value = String(ink.width)
  el('width-value').textContent = ink.width + ' px'
  const sample = el('preview').firstElementChild as HTMLElement
  sample.style.height = ink.width + 'px'
  sample.style.background = ink.colour
  sample.style.opacity = nib === 'marker' ? '0.4' : nib === 'pencil' ? '0.68' : '1'
  ;(button('swatch').firstElementChild as HTMLElement).style.background = ink.colour
  for (const b of all('[data-colour]'))
    b.setAttribute('aria-pressed', String(b.dataset.colour === ink.colour))
  field('pressure').parentElement!.hidden = nib === 'marker'
}
for (const [name, colour] of colours) {
  const b = document.createElement('button')
  b.dataset.colour = colour
  b.setAttribute('aria-label', name)
  b.title = name
  const dot = document.createElement('span')
  dot.style.backgroundColor = colour
  b.append(dot)
  b.onclick = () => {
    settings.nibs[nib].colour = colour
    updatePalette()
    remember()
    closePanels()
  }
  el('colours').append(b)
}
field('width').oninput = () => {
  settings.nibs[nib].width = field('width').valueAsNumber
  updatePalette()
  remember()
}
field('pressure').checked = settings.pressure
field('pressure').onchange = () => {
  settings.pressure = field('pressure').checked
  remember()
}
field('pen-only').checked = settings.penOnly
field('pen-only').onchange = () => {
  settings.penOnly = field('pen-only').checked
  settings.autoPen = false
  remember()
}
for (const b of all('[data-tool]')) b.onclick = () => choose(b.dataset.tool as Tool)
for (const b of all('.close')) b.onclick = closePanels
button('swatch').onclick = () => {
  if (settings.tool !== nib) choose(nib)
  toggle(palette, button('swatch'))
}
button('more').onclick = () => toggle(menu, button('more'))
function fold() {
  el('dock').classList.toggle('folded', settings.folded)
  const b = button('fold')
  b.title = settings.folded ? 'Show tools' : 'Hide tools'
  b.setAttribute('aria-label', b.title)
  b.innerHTML = settings.folded
    ? '<i data-lucide="panel-left-open"></i>'
    : '<i data-lucide="panel-left-close"></i>'
  createIcons({ icons, root: b })
  closePanels()
}
button('fold').onclick = () => {
  settings.folded = !settings.folded
  fold()
  remember()
}
function paper(style: Paper) {
  settings.style = style
  for (const b of all('[data-paper]'))
    b.setAttribute('aria-pressed', String(b.dataset.paper === style))
  refresh()
}
for (const b of all('[data-paper]'))
  b.onclick = () => {
    paper(b.dataset.paper as Paper)
    remember()
    closePanels()
  }

function zoom(scale: number) {
  const centre = { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 }
  zoomAt(camera, world(camera, centre), centre, scale)
  refresh()
  remember()
}
button('zoom').onclick = () => zoom(1)
button('in').onclick = () => zoom(camera.zoom * 1.25)
button('out').onclick = () => zoom(camera.zoom / 1.25)
button('fit').onclick = () => {
  const { minX, minY, maxX, maxY } = book.index.toJSON()
  const w = canvas.clientWidth,
    h = canvas.clientHeight
  if (Number.isFinite(minX)) {
    const left = w > 600 && h > 530 ? 88 : 16,
      top = left === 88 ? 16 : 76
    const scale = clamp(
      Math.min((w - left - 30) / (maxX - minX), (h - top - 30) / (maxY - minY)),
      0.125,
      2,
    )
    zoomAt(
      camera,
      { x: (minX + maxX) / 2, y: (minY + maxY) / 2 },
      { x: (w + left - 16) / 2, y: (h + top - 16) / 2 },
      scale,
    )
  } else Object.assign(camera, { x: 0, y: 0, zoom: 1 })
  closePanels()
  refresh()
  remember()
}
button('undo').onclick = () => {
  if (!input.busy) {
    closePanels()
    commit(book.undo())
  }
}
button('redo').onclick = () => {
  if (!input.busy) {
    closePanels()
    commit(book.redo())
  }
}
const clearHTML = button('clear').innerHTML
function resetClear() {
  button('clear').innerHTML = clearHTML
}
button('clear').onclick = () => {
  if (button('clear').textContent !== 'Clear all writing?') {
    button('clear').textContent = 'Clear all writing?'
    return
  }
  commit(book.edit({ add: [], remove: book.index.all() }))
  closePanels()
}
button('export').onclick = () => {
  closePanels()
  const image = sheet.export(settings.style)
  if (!image) return
  image.toBlob((blob) => {
    if (!blob) {
      notice('Could not export this page')
      return
    }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'Notebook-' + new Date().toISOString().slice(0, 10) + '.png'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 60000)
    image.width = image.height = 0
  }, 'image/png')
}
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closePanels()
    return
  }
  if (e.repeat || input.busy || e.target instanceof HTMLInputElement) return
  const k = e.key.toLowerCase()
  if (e.metaKey || e.ctrlKey) {
    if (k === 'z') {
      e.preventDefault()
      button(e.shiftKey ? 'redo' : 'undo').click()
    }
    return
  }
  const shortcuts: Record<string, Tool> = { p: 'pen', b: 'pencil', h: 'marker', e: 'eraser' }
  if (shortcuts[k] && shortcuts[k] !== settings.tool) choose(shortcuts[k])
})
fold()
updatePalette()
updateButtons()
paper(settings.style)
resize()

if (
  import.meta.env.PROD &&
  window.isSecureContext &&
  location.protocol.startsWith('http') &&
  location.hostname !== 'tauri.localhost' &&
  'serviceWorker' in navigator
) {
  const workers = navigator.serviceWorker
  const build = el('build')
  const reload = button('reload')
  build.textContent = 'Build ' + build.dataset.version!.slice(0, 8)
  el('release').hidden = false
  reload.onclick = () => {
    if (failed || pending || input.busy) {
      if (!failed) notice('Finish writing and wait for the save to complete.')
      return
    }
    location.reload()
  }
  // Home Screen apps can resume the same document. Offer an update without
  // interrupting a stroke, discarding undo history or reloading a failed save.
  workers.addEventListener('message', (e) => {
    if (e.data?.type === 'release' && e.data.version !== build.dataset.version) {
      reload.textContent = 'Load update'
    }
  })
  workers
    .register('/sw.js', { updateViaCache: 'none' })
    .then((registration) => {
      const check = () => {
        if (!document.hidden && navigator.onLine) registration.update().catch(() => {})
      }
      document.addEventListener('visibilitychange', check)
      window.addEventListener('online', check)
    })
    .catch(() => {
      if (!failed && navigator.onLine) notice('Offline mode unavailable')
    })
}
