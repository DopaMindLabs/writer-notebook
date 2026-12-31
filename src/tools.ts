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
} from 'lucide'
import type { Brush, Camera } from './ink.ts'
import type { Paper } from './board.ts'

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
}
export const el = (id: string) => document.getElementById(id)!
export const btn = (id: string) => el(id) as HTMLButtonElement
export const field = (id: string) => el(id) as HTMLInputElement
export const all = (s: string) => document.querySelectorAll<HTMLButtonElement>(s)
export const press = (b: HTMLElement, on: boolean) => b.setAttribute('aria-pressed', String(on))
export function showIcon(b: HTMLElement, name: string) {
  b.innerHTML = '<i data-lucide="' + name + '"></i>'
  createIcons({ icons, root: b })
}
export type Nib = 'pen' | 'pencil' | 'marker'
export type Tool = Nib | 'eraser' | 'select' | 'hand'
export const pigments = [
  '#232725',
  '#747774',
  '#2148ad',
  '#168eb5',
  '#177460',
  '#7c4fb4',
  '#c84239',
  '#e97130',
  '#eab332',
  '#ed5487',
  '#93d090',
  '#ffffff',
]
export const papers = ['#ffeb99', '#f7bcac', '#c3e9cf', '#b9dfff', '#e2c9f8']
const KEY = 'writer-board-preferences-v1'
interface Settings {
  camera: Camera
  paper: Paper
  pressure: boolean
  finger: boolean
  auto: boolean
  brushes: Record<Nib, Brush>
}
function preferences(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (
      saved?.brushes?.pen &&
      saved.camera.zoom >= 0.125 &&
      saved.camera.zoom <= 8 &&
      Number.isFinite(saved.camera.x) &&
      Number.isFinite(saved.camera.y)
    )
      return saved
  } catch {}
  return {
    camera: { x: 0, y: 0, zoom: 1 },
    paper: 'dots',
    pressure: true,
    finger: true,
    auto: true,
    brushes: {
      pen: { colour: pigments[0], width: 2.25, opacity: 1 },
      pencil: { colour: pigments[0], width: 1.75, opacity: 0.68 },
      marker: { colour: '#ffd749', width: 18, opacity: 0.4 },
    },
  }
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
let timer = 0
export function toast(text: string, delay = 1800) {
  clearTimeout(timer)
  el('toast').textContent = text
  el('toast').hidden = !text
  if (delay) timer = window.setTimeout(() => (el('toast').hidden = true), delay)
}
export let tool: Tool = 'pen',
  nib: Nib = 'pen'
export function closePanels() {
  const wasOpen = !!document.querySelector('section:not([hidden])')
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
}
export function choose(next: Tool) {
  closePanels()
  tool = next
  if (next === 'pen' || next === 'marker' || next === 'pencil') nib = next
  document.body.dataset.tool = next
  for (const b of all('button[data-tool]')) {
    press(b, b.dataset.tool === tool)
    const brush = prefs.brushes[b.dataset.tool as Nib]
    if (brush) b.style.setProperty('--pigment', brush.colour)
  }
  updatePalette()
}
function updatePalette() {
  const b = prefs.brushes[nib]
  const slider = field('width')
  slider.min = nib === 'marker' ? '5' : '0.5'
  slider.max = nib === 'marker' ? '32' : '10'
  slider.value = String(b.width)
  el('size').textContent = b.width + ' px'
  const sample = el('preview').firstElementChild as HTMLElement
  sample.style.backgroundColor = b.colour
  sample.style.height = b.width + 'px'
  sample.style.opacity = String(b.opacity)
  el('brush').textContent = { pen: 'Pen', pencil: 'Pencil', marker: 'Highlighter' }[nib]
  ;(btn('colour').firstElementChild as HTMLElement).style.backgroundColor = b.colour
  for (const swatch of all('[data-colour]')) press(swatch, swatch.dataset.colour === b.colour)
}

export function setupTools(unselect: () => void, redraw: () => void) {
  createIcons({ icons })
  for (const b of all('button[aria-label]')) b.title = b.getAttribute('aria-label')!
  for (const b of all('button[data-tool]'))
    b.onclick = () => {
      const next = b.dataset.tool as Tool
      if (next === tool && next === nib) {
        panel('palette', btn('colour'))
        return
      }
      unselect()
      choose(next)
    }
  for (const b of all('[aria-controls]'))
    b.onclick = () => {
      if (b.id === 'colour' && tool !== nib) {
        unselect()
        choose(nib)
      }
      panel(b.getAttribute('aria-controls')!, b)
    }
  for (const [i, colour] of pigments.entries()) {
    const b = document.createElement('button')
    b.dataset.colour = colour
    b.setAttribute(
      'aria-label',
      [
        'Ink',
        'Graphite',
        'Blue',
        'Sky',
        'Green',
        'Purple',
        'Red',
        'Orange',
        'Gold',
        'Pink',
        'Mint',
        'White',
      ][i],
    )
    const dot = document.createElement('span')
    dot.style.backgroundColor = colour
    b.append(dot)
    b.onclick = () => {
      prefs.brushes[nib].colour = colour
      choose(nib)
      remember()
    }
    el('swatches').append(b)
  }
  field('width').oninput = () => {
    prefs.brushes[nib].width = field('width').valueAsNumber
    updatePalette()
    queueSave()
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
