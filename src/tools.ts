import {
  createIcons,
  Undo2,
  Redo2,
  ChevronDown,
  MousePointer2,
  Hand,
  StickyNote,
  Type,
  Shapes,
  ImagePlus,
  Maximize,
  Minimize,
  Plus,
  Minus,
  Scan,
  Download,
  Trash2,
  BringToFront,
  Palette,
  SquarePen,
  Copy,
  Square,
  Circle,
  ArrowRight,
  BookMarked,
  PenTool,
  Pencil,
  Highlighter,
  Paintbrush,
  Eraser,
  Brush as BrushIcon,
  PenLine,
  SprayCan,
  PencilLine,
  PaintBucket,
  Triangle,
  Diamond,
  Slash,
  Check,
  Sun,
  Blend,
  BookmarkPlus,
  X,
} from 'lucide'
import type { Brush, BrushTip, Camera } from '@dopamindlabs/drawing-engine'
import type { Paper } from '@dopamindlabs/drawing-engine'
import { defaultBrush, figureNames, type FigureKind, type Fill } from '@dopamindlabs/drawing-engine'
import { pigments } from './colour.ts'
import { colourPicker } from './picker.ts'
import { btn, el, field, all, press } from './ui.ts'
export { btn, el, field, toast } from './ui.ts'
export { pigments } from './colour.ts'

const icons = {
  Undo2,
  Redo2,
  ChevronDown,
  MousePointer2,
  Hand,
  StickyNote,
  Type,
  Shapes,
  ImagePlus,
  Maximize,
  Minimize,
  Plus,
  Minus,
  Scan,
  Download,
  Trash2,
  BringToFront,
  Palette,
  SquarePen,
  Copy,
  Square,
  Circle,
  ArrowRight,
  BookMarked,
  PenTool,
  Pencil,
  Highlighter,
  Paintbrush,
  Eraser,
  Brush: BrushIcon,
  PenLine,
  SprayCan,
  PencilLine,
  PaintBucket,
  Triangle,
  Diamond,
  Slash,
  Check,
  Sun,
  Blend,
  BookmarkPlus,
  X,
}
export function showIcon(b: HTMLElement, name: string) {
  b.innerHTML = '<i data-lucide="' + name + '"></i>'
  createIcons({ icons, root: b })
}

export type Nib = 'pen' | 'pencil' | 'marker' | BrushTip
export type Tool = Nib | FigureKind | 'eraser' | 'select' | 'hand'
type Instrument = Exclude<Tool, 'select' | 'hand'>
const labels: Record<Instrument, string> = {
  pen: 'Pen',
  pencil: 'Pencil',
  marker: 'Highlighter',
  brush: 'Brush pen',
  monoline: 'Monoline',
  soft: 'Airbrush',
  charcoal: 'Charcoal',
  eraser: 'Eraser',
  ...figureNames,
}
const drawings: Record<BrushTip | FigureKind, string> = {
  brush: 'brush',
  monoline: 'pen-line',
  soft: 'spray-can',
  charcoal: 'pencil-line',
  line: 'slash',
  arrow: 'arrow-right',
  box: 'square',
  ellipse: 'circle',
  triangle: 'triangle',
  diamond: 'diamond',
}
const drawingTool = (name: Tool): name is keyof typeof drawings => Object.hasOwn(drawings, name)
function maximum(name: Instrument) {
  switch (name) {
    case 'soft':
      return 240
    case 'marker':
    case 'eraser':
    case 'brush':
    case 'charcoal':
      return 160
    default:
      return 100
  }
}
export const papers = ['#ffeb99', '#f7bcac', '#c3e9cf', '#b9dfff', '#e2c9f8']
const KEY = 'writer-board-preferences-v1'

interface Settings {
  camera: Camera
  paper: Paper
  pressure: boolean
  finger: boolean
  auto: boolean
  snap: boolean
  fill: Fill
  brushes: Record<Instrument, Brush>
}
function preferences(): Settings {
  const defaults: Settings = {
    camera: { x: 0, y: 0, zoom: 1 },
    paper: 'dots',
    pressure: true,
    finger: true,
    auto: true,
    snap: false,
    fill: 'none',
    brushes: Object.fromEntries(
      (Object.keys(labels) as Instrument[]).map((name) => [name, defaultBrush(name)]),
    ) as Record<Instrument, Brush>,
  }
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (
      saved?.brushes?.pen &&
      saved.camera.zoom >= 0.125 &&
      saved.camera.zoom <= 8 &&
      Number.isFinite(saved.camera.x) &&
      Number.isFinite(saved.camera.y)
    )
      return { ...defaults, ...saved, brushes: { ...defaults.brushes, ...saved.brushes } }
  } catch {}
  return defaults
}
export const prefs = preferences()
export const camera = prefs.camera
let saveTimer = 0
export function remember() {
  clearTimeout(saveTimer)
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs))
  } catch {}
}
export function queueSave() {
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(remember, 150)
}

export let tool: Tool = 'pen'
let instrument: Instrument = 'pen'
let finishSelection: ((colour: string) => void) | undefined
let draft: Brush
let picker: ReturnType<typeof colourPicker>
export function closePanels() {
  const wasOpen = !!document.querySelector('section:not([hidden])')
  finishSelection = undefined
  for (const panel of document.querySelectorAll('section')) panel.hidden = true
  for (const b of all('[aria-controls]')) b.setAttribute('aria-expanded', 'false')
  btn('clear').querySelector('span')!.textContent = 'Clear board'
  return wasOpen
}
function panel(id: string, trigger: HTMLElement) {
  const show = el(id).hidden
  closePanels()
  el(id).hidden = !show
  trigger.setAttribute('aria-expanded', String(show))
  if (show) {
    el(id).scrollTop = 0
    if (id === 'palette')
      picker(
        prefs.brushes[instrument],
        labels[instrument],
        maximum(instrument),
        instrument === 'eraser' ? 'eraser' : 'brush',
      )
  }
}
export function editColour(current: string, apply: (colour: string) => void) {
  closePanels()
  draft = { colour: current, width: 1, opacity: 1 }
  finishSelection = apply
  picker(draft, 'Selection', 1, 'colour')
  el('palette').hidden = false
}
function syncColour() {
  const brush = prefs.brushes[instrument]
  const swatch = btn('colour').firstElementChild as HTMLElement
  swatch.style.backgroundColor = brush.colour
  const rubber = instrument === 'eraser'
  swatch.classList.toggle('rubber', rubber)
  btn('colour').title = rubber ? 'Eraser size' : 'Colour, thickness and opacity'
  btn('colour').setAttribute('aria-label', btn('colour').title)
}
export function choose(next: Tool) {
  closePanels()
  tool = next
  if (next !== 'select' && next !== 'hand') {
    instrument = next
  }
  document.body.dataset.tool = next
  for (const b of all('button[data-tool],button[data-brush],button[data-draw]'))
    press(b, (b.dataset.tool ?? b.dataset.brush ?? b.dataset.draw) === next)
  const active = drawingTool(next)
  press(btn('draw'), active)
  showIcon(el('drawIcon'), active ? drawings[next] : 'paintbrush')
  btn('draw').title = active ? 'Drawing tools · ' + labels[next] : 'Drawing tools'
  syncColour()
}

export function setupTools(unselect: () => void, redraw: () => void) {
  for (const [name, title] of Object.entries(figureNames)) {
    const kind = name as FigureKind
    for (const action of ['shape', 'draw']) {
      const b = document.createElement('button')
      b.dataset[action] = kind
      b.setAttribute('aria-label', title)
      b.innerHTML = '<i data-lucide="' + drawings[kind] + '"></i>' + title
      if (action === 'draw')
        b.onclick = () => {
          unselect()
          choose(kind)
        }
      el(action === 'draw' ? 'drawShapes' : 'quickShapes').append(b)
    }
  }
  createIcons({ icons })
  picker = colourPicker(
    () => {
      if (!finishSelection) {
        syncColour()
        queueSave()
      }
    },
    () => {
      const apply = finishSelection
      closePanels()
      if (apply) apply(draft.colour)
      else remember()
    },
  )
  for (const b of all('button[aria-label]')) b.title = b.getAttribute('aria-label')!
  for (const b of all('button[data-tool],button[data-brush]'))
    b.onclick = () => {
      const next = (b.dataset.tool ?? b.dataset.brush) as Tool
      if (next === tool && next === instrument) {
        panel('palette', btn('colour'))
        return
      }
      unselect()
      choose(next)
    }
  for (const b of all('[aria-controls]'))
    b.onclick = () => {
      if (b.id === 'colour' && tool !== instrument) {
        unselect()
        choose(instrument)
      }
      panel(b.getAttribute('aria-controls')!, b)
    }
  for (const b of all('button[data-fill]')) {
    press(b, b.dataset.fill === prefs.fill)
    b.onclick = () => {
      prefs.fill = b.dataset.fill as Fill
      for (const option of all('button[data-fill]')) press(option, option === b)
      remember()
    }
  }
  field('snap').checked = prefs.snap
  field('snap').onchange = () => {
    prefs.snap = field('snap').checked
    remember()
  }
  for (const opt of ['pressure', 'finger'] as const) {
    field(opt).checked = prefs[opt]
    field(opt).onchange = () => {
      prefs[opt] = field(opt).checked
      if (opt === 'finger') prefs.auto = false
      remember()
    }
  }
  for (const b of all('[data-paper]')) {
    press(b, b.dataset.paper === prefs.paper)
    b.onclick = () => {
      prefs.paper = b.dataset.paper as Paper
      for (const option of all('[data-paper]')) press(option, option === b)
      remember()
      closePanels()
      redraw()
    }
  }
  btn('focus').onclick = () => {
    closePanels()
    unselect()
    const on = document.body.classList.toggle('focus')
    const b = btn('focus')
    b.title = on ? 'Show tools' : 'Hide tools'
    b.setAttribute('aria-label', b.title)
    showIcon(b, on ? 'minimize' : 'maximize')
  }
  choose('pen')
}
