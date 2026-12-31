import { createIcons, ArrowLeft, PenTool, Pencil, Play, Pause, RotateCcw } from 'lucide'
import { Notebook } from '../../src/ink.ts'
import { attachInput, type WritingSettings } from '../../src/input.ts'
import { Sheet } from '../../src/render.ts'
import { save } from '../../src/store.ts'
import { replay } from './replay.ts'
import type { Example } from './trace.ts'

createIcons({ icons: { ArrowLeft, PenTool, Pencil, Play, Pause, RotateCcw } })
const el = (id: string) => document.getElementById(id)!
const button = (id: string) => el(id) as HTMLButtonElement
const canvas = el('ink') as HTMLCanvasElement
const book = new Notebook()
const camera = { x: 0, y: 0, zoom: 1 }
const sheet = new Sheet(el('paper') as HTMLCanvasElement, canvas, book)
const settings: WritingSettings = {
  tool: 'pen',
  penOnly: true,
  pressure: true,
  nibs: {
    pen: { colour: '#242421', width: 2.25 },
    pencil: { colour: '#242421', width: 1.5 },
    marker: { colour: '#ffcc15', width: 18 },
  },
}

// Only the generated trace exercises persistent writes. The real-pencil
// check is transient and neither test opens the user's notebook.
let db: IDBDatabase | undefined
function noStorage() {
  db = undefined
  el('about').textContent =
    'Simulated pen at 240 samples/s. Storage unavailable, testing drawing only.'
}
try {
  db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('writer-handwriting-test', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('ink', { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
} catch {
  noStorage()
}

let manual = false,
  running = false,
  strokes = 0,
  touches = 0,
  downs = 0,
  ups = 0,
  cancelled = 0
let example: Example = 'logic'
let player: ReturnType<typeof replay> | undefined
const noop = () => {}
const input = attachInput({
  canvas,
  book,
  settings,
  camera,
  hidePanels: () => false,
  remember: noop,
  onStylus: noop,
  invalidate: (s) => sheet.invalidate(s),
  refresh(redraw) {
    if (redraw) sheet.draw(camera, 'plain', input.omitted)
    sheet.preview(camera, input.ink)
  },
  commit(change, ink) {
    if (!change) return
    if (ink) {
      sheet.append(camera, ink)
      strokes++
      if (manual) el('written').textContent = String(strokes)
      else if (db) save(db, change).catch(noStorage)
    } else sheet.draw(camera, 'plain', input.omitted)
  },
})

// Count raw pen contacts separately from completed ink. Keep touch and
// mouse input out of the scratch area, including two-finger navigation.
for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const) {
  canvas.addEventListener(
    type,
    (e) => {
      if (e.pointerType !== 'pen') return e.stopImmediatePropagation()
      if (!manual) return
      if (type === 'pointerdown') el('downs').textContent = String(++downs)
      if (type === 'pointerup') el('ups').textContent = String(++ups)
      if (type === 'pointercancel') el('cancelled').textContent = String(++cancelled)
    },
    true,
  )
}
// Let single contacts use the same touch handling as the editor. Count only
// touches explicitly labelled as a stylus, never fingers or guessed contacts.
for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const) {
  canvas.addEventListener(
    type,
    (e) => {
      if (manual && type === 'touchstart') {
        for (const t of Array.from(e.changedTouches)) {
          if ('touchType' in t && t.touchType === 'stylus') {
            el('touchCount').hidden = false
            el('touches').textContent = String(++touches)
          }
        }
      }
      if (e.targetTouches.length > 1) {
        if (e.cancelable) e.preventDefault()
        e.stopImmediatePropagation()
      }
    },
    { capture: true, passive: false },
  )
}
canvas.addEventListener('wheel', (e) => e.stopImmediatePropagation(), true)
window.addEventListener(
  'keydown',
  (event) => {
    if (event.code === 'Space' && event.target === document.body) event.stopImmediatePropagation()
  },
  true,
)

function setPlay(playing: boolean, text: string) {
  running = playing
  const play = button('play')
  play.classList.toggle('playing', playing)
  play.setAttribute('aria-label', text)
  play.querySelector('span')!.textContent = text
}

function reset(autoplay: boolean) {
  player?.clear()
  player = undefined
  input.finish()
  strokes = touches = downs = ups = cancelled = 0
  for (const id of ['touches', 'downs', 'ups', 'written', 'cancelled']) el(id).textContent = '0'
  book.index.clear()
  sheet.invalidate({ minX: -Infinity, minY: -Infinity, maxX: Infinity, maxY: Infinity })
  sheet.draw(camera, 'plain', input.omitted)
  setPlay(false, 'Play')
  if (manual) return
  if (db) db.transaction('ink', 'readwrite').objectStore('ink').clear()
  player = replay(
    canvas,
    example,
    () => strokes,
    () => setPlay(false, 'Replay'),
  )
  if (autoplay) toggle()
}

function toggle() {
  if (running) {
    player?.pause()
    setPlay(false, 'Resume')
    return
  }
  if (!player || player.done) reset(false)
  setPlay(true, 'Pause')
  player?.play()
}

function mode(usePen: boolean) {
  if (manual === usePen) return
  input.finish()
  manual = usePen
  history.replaceState(null, '', location.pathname + location.search + (manual ? '#pencil' : ''))
  document.body.classList.toggle('manual', manual)
  for (const id of ['restart', 'play', 'meters', 'about', 'examples']) el(id).hidden = manual
  for (const id of ['clear', 'counts', 'instructions']) el(id).hidden = !manual
  button('manual').setAttribute('aria-pressed', String(manual))
  button('demo').setAttribute('aria-pressed', String(!manual))
  reset(!manual)
}
button('play').onclick = toggle
button('restart').onclick = () => reset(true)
button('clear').onclick = () => reset(false)
button('manual').onclick = () => mode(true)
button('demo').onclick = () => mode(false)
for (const name of ['logic', 'note'] as const) {
  button(name).onclick = () => {
    if (name === example) return
    button(example).setAttribute('aria-pressed', 'false')
    example = name
    button(example).setAttribute('aria-pressed', 'true')
    el('lines').setAttribute('aria-label', button(example).textContent!)
    reset(true)
  }
}
for (const tool of ['pen', 'pencil'] as const) {
  button(tool).onclick = () => {
    if (tool === settings.tool) return
    settings.tool = tool
    for (const name of ['pen', 'pencil'])
      button(name).setAttribute('aria-pressed', String(name === tool))
    if (!manual) reset(true)
  }
}
function resize() {
  if (sheet.resize(canvas.clientWidth, canvas.clientHeight)) {
    if (manual) sheet.draw(camera, 'plain', input.omitted)
    else reset(running)
  }
}
// attachInput ends any open stroke on suspension. Drop the incomplete
// timing run instead of claiming a long background interval was a stall.
function suspend() {
  if (player && !player.done) reset(false)
}
window.addEventListener('blur', suspend)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) suspend()
})
new ResizeObserver(resize).observe(canvas)
sheet.resize(canvas.clientWidth, canvas.clientHeight)
window.addEventListener('hashchange', () => mode(location.hash === '#pencil'))
mode(location.hash === '#pencil')
if (!manual) reset(!document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches)
document.body.dataset.ready = 'true'
