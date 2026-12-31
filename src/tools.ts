import {
  createElement,
  createIcons,
  Undo2,
  Redo2,
  ChevronDown,
  MousePointer2,
  StickyNote,
  Type,
  Shapes,
  ImagePlus,
  Maximize,
  Minimize,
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
  Paintbrush,
  Brush as BrushIcon,
  PenLine,
  SprayCan,
  Droplets,
  PencilLine,
  PaintBucket,
  Triangle,
  Diamond,
  Slash,
} from 'lucide'
import type { Brush, BrushTip, Camera } from '@dopamindlabs/drawing-engine'
import type { Paper } from '@dopamindlabs/drawing-engine'
import {
  defineBrush,
  watercolour,
  type WashSettings,
  defaultBrush,
  figureNames,
  type FigureKind,
  type Fill,
} from '@dopamindlabs/drawing-engine'

import type { Drawing } from '@dopamindlabs/drawing-engine'
import { createToolbar, type Toolbar } from '@dopamindlabs/drawing-controls/toolbar'
import {
  createColourWheel,
  type ColourWheel,
  type ColourValue,
} from '@dopamindlabs/drawing-controls/colour-wheel'
import { createPaletteManager, type PaletteManager } from '@dopamindlabs/drawing-controls/palettes'
export { pigments } from '@dopamindlabs/drawing-controls/palettes'
import { btn, el, field, all, press, toast } from './ui.ts'
export { btn, el, field, toast } from './ui.ts'
const icons = {
  Undo2,
  Redo2,
  ChevronDown,
  MousePointer2,
  StickyNote,
  Type,
  Shapes,
  ImagePlus,
  Maximize,
  Minimize,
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
  Paintbrush,
  Brush: BrushIcon,
  PenLine,
  SprayCan,
  Droplets,
  PencilLine,
  PaintBucket,
  Triangle,
  Diamond,
  Slash,
}
export type Nib = 'pen' | 'pencil' | 'marker' | BrushTip
export type Tool = Nib | FigureKind | 'eraser' | 'select' | 'hand'
type Instrument = Exclude<Tool, 'select' | 'hand'>
const labels: Record<Instrument, string> = {
  pen: 'Pen',
  pencil: 'Pencil',
  marker: 'Highlighter',
  watercolour: 'Watercolour',
  brush: 'Brush pen',
  monoline: 'Monoline',
  soft: 'Airbrush',
  charcoal: 'Charcoal',
  eraser: 'Eraser',
  ...figureNames,
}
const drawings: Record<BrushTip | FigureKind, string> = {
  watercolour: 'droplets',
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
    case 'watercolour':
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

let engine: Drawing
let toolbar: Toolbar
let wheel: ColourWheel
let palettes: PaletteManager
let selection: { colour: string; apply: (colour: string) => void } | undefined
const swatch = document.createElement('span')
swatch.setAttribute('part', 'swatch')
const drawIcons = {
  watercolour: Droplets,
  brush: BrushIcon,
  monoline: PenLine,
  soft: SprayCan,
  charcoal: PencilLine,
  line: Slash,
  arrow: ArrowRight,
  box: Square,
  ellipse: Circle,
  triangle: Triangle,
  diamond: Diamond,
}
function drawIcon() {
  const span = document.createElement('span')
  span.style.display = 'flex'
  const main = createElement(drawingTool(tool) ? drawIcons[tool] : Paintbrush)
  const caret = createElement(ChevronDown)
  main.classList.add('lucide')
  caret.setAttribute('part', 'chevron')
  span.append(main, caret)
  return span
}
const panels = { drawing: 'draw', shapes: 'shape', palette: 'colour' } as const
export function closePanels() {
  const wasOpen = !!document.querySelector('section:not([hidden])')
  selection = undefined
  for (const panel of document.querySelectorAll('section')) panel.hidden = true
  for (const button of Object.values(panels)) toolbar?.setExpanded(button, false)
  btn('more').setAttribute('aria-expanded', 'false')
  btn('clear').querySelector('span')!.textContent = 'Clear board'
  return wasOpen
}
export function pickingColour() {
  return !el('palette').hidden
}
const washControls: Record<keyof WashSettings, string> = {
  flow: 'Pigment',
  wetness: 'Water',
  granulation: 'Grain',
  pooling: 'Edge pooling',
}
function mountWashSettings() {
  const controls = el('washSliders')
  const sliders = new Map<keyof WashSettings, () => void>()
  for (const key of Object.keys(washControls) as (keyof WashSettings)[]) {
    const row = document.createElement('label')
    const label = document.createElement('span')
    label.textContent = washControls[key]
    const input = document.createElement('input')
    input.type = 'range'
    input.min = '0'
    input.max = '100'
    input.id = 'wash-' + key
    const number = document.createElement('output')
    number.htmlFor.add(input.id)
    function refresh() {
      input.value = String(Math.round(prefs.brushes.watercolour[key]! * 100))
      number.value = input.value + '%'
    }
    input.oninput = () => {
      prefs.brushes.watercolour[key] = input.valueAsNumber / 100
      number.value = input.value + '%'
      syncEngine()
      queueSave()
    }
    row.htmlFor = input.id
    row.append(label, input, number)
    controls.append(row)
    refresh()
    sliders.set(key, refresh)
  }
  btn('washReset').onclick = () => {
    for (const [key, refresh] of sliders) {
      prefs.brushes.watercolour[key] = watercolour[key]
      refresh()
    }
    syncEngine()
    remember()
  }
}
function showPicker() {
  el('washSettings').hidden = !!selection || instrument !== 'watercolour'
  const eraser = !selection && instrument === 'eraser'
  const brush = prefs.brushes[instrument]
  wheel.configure({
    label: selection ? 'Selection' : labels[instrument],
    colour: selection?.colour ?? brush.colour,
    opacity: brush.opacity,
    width: brush.width,
    min: eraser ? 4 : 0.5,
    max: maximum(instrument),
    showOpacity: !selection && !eraser,
    showColour: !eraser,
    showWidth: !selection,
  })
  palettes.setColour(selection?.colour ?? brush.colour)
  palettes.resetView()
  el('paletteHost').hidden = el('colourRule').hidden = eraser
}
function panel(name: keyof typeof panels | 'menu') {
  const show = el(name).hidden
  closePanels()
  if (!show) return
  el(name).hidden = false
  el(name).scrollTop = 0
  if (name === 'menu') btn('more').setAttribute('aria-expanded', 'true')
  else toolbar.setExpanded(panels[name], true)
  if (name === 'palette') showPicker()
}
export function editColour(colour: string, apply: (colour: string) => void) {
  closePanels()
  selection = { colour, apply }
  showPicker()
  el('palette').scrollTop = 0
  el('palette').hidden = false
}
function syncEngine() {
  if (tool === 'select') return
  if (tool === 'hand') {
    engine.setTool('hand')
    return
  }
  if (tool === 'watercolour') {
    const preset = defineBrush({
      ...watercolour,
      ...prefs.brushes.watercolour,
      id: 'notebook-wash',
      tip: 'watercolour',
    })
    engine.setTool(preset, { pressure: prefs.pressure })
    return
  }
  const { colour, opacity, width } = prefs.brushes[tool]
  engine.setTool(tool, {
    colour,
    opacity,
    width,
    pressure: prefs.pressure,
    snap: prefs.snap,
    fill: prefs.fill,
  })
}
function applyValue(value: Partial<ColourValue>) {
  if (selection) {
    selection.colour = value.colour ?? selection.colour
    return
  }
  const brush = prefs.brushes[instrument]
  Object.assign(brush, value)
  swatch.style.backgroundColor = brush.colour
  syncEngine()
  queueSave()
}
function finishColour() {
  const draft = selection
  closePanels()
  if (draft) draft.apply(draft.colour)
  else remember()
}
export function choose(next: Tool) {
  closePanels()
  tool = next
  if (next !== 'select' && next !== 'hand') instrument = next
  document.body.dataset.tool = next
  for (const b of all('[data-brush],[data-draw]'))
    press(b, (b.dataset.brush ?? b.dataset.draw) === next)
  toolbar.setActive(drawingTool(tool) ? 'draw' : tool)
  toolbar.update('draw', {
    icon: drawIcon,
    label: drawingTool(tool) ? 'Drawing tools · ' + labels[tool] : 'Drawing tools',
  })
  toolbar.update('colour', {
    label: instrument === 'eraser' ? 'Eraser size' : 'Colour, thickness and opacity',
  })
  swatch.style.backgroundColor = prefs.brushes[instrument].colour
  syncEngine()
}
type AppActions = {
  note: () => void
  text: () => void
  photo: () => void
  shape: (kind: FigureKind) => void
}
export function setupTools(drawing: Drawing, actions: AppActions, unselect: () => void) {
  engine = drawing
  function activate(name: Tool) {
    if (name === tool && name === instrument) {
      panel('palette')
      return
    }
    unselect()
    choose(name)
  }
  toolbar = createToolbar({
    label: 'Board tools',
    tools: [
      { id: 'select', label: 'Select and move', icon: () => createElement(MousePointer2) },
      'hand',
      'divider',
      'pen',
      'pencil',
      'marker',
      { id: 'draw', label: 'Drawing tools', icon: drawIcon },
      'eraser',
      {
        id: 'colour',
        label: 'Colour, thickness and opacity',
        icon: () => swatch,
        action: () => {
          if (tool !== instrument) {
            unselect()
            choose(instrument)
          }
          panel('palette')
        },
      },
      'divider',
      {
        id: 'note',
        label: 'Sticky note',
        icon: () => createElement(StickyNote),
        action: actions.note,
      },
      { id: 'text', label: 'Text', icon: () => createElement(Type), action: actions.text },
      {
        id: 'shape',
        label: 'Insert shape',
        icon: () => createElement(Shapes),
        action: () => panel('shapes'),
      },
      {
        id: 'photo',
        label: 'Add image',
        icon: () => createElement(ImagePlus),
        action: actions.photo,
      },
    ],
    onSelect(id) {
      if (id === 'draw') {
        toolbar.setActive(drawingTool(tool) ? 'draw' : tool)
        panel('drawing')
      } else activate(id as Tool)
    },
  })
  toolbar.mount(el('dock'))
  palettes = createPaletteManager({
    storageKey: 'writer-board-palettes-v1',
    inline: true,
    onStorageError: () => toast('Unable to save palettes on this device.'),
    onSelect(colour) {
      applyValue({ colour })
      finishColour()
    },
  })
  wheel = createColourWheel({
    inline: true,
    onChange(value) {
      palettes.setColour(value.colour)
      applyValue(value)
    },
    onApply: finishColour,
  })
  mountWashSettings()
  wheel.mount(el('colourHost'))
  palettes.mount(el('paletteHost'))
  btn('more').onclick = () => panel('menu')
  for (const b of all('[data-brush]')) b.onclick = () => activate(b.dataset.brush as Tool)
  for (const [name, title] of Object.entries(figureNames)) {
    const kind = name as FigureKind
    for (const action of ['shape', 'draw']) {
      const b = document.createElement('button')
      b.dataset[action] = kind
      b.setAttribute('aria-label', title)
      b.innerHTML = '<i data-lucide="' + drawings[kind] + '"></i>' + title
      if (action === 'shape')
        b.onclick = () => {
          closePanels()
          actions.shape(kind)
        }
      else
        b.onclick = () => {
          unselect()
          choose(kind)
        }
      el(action === 'draw' ? 'drawShapes' : 'quickShapes').append(b)
    }
  }
  createIcons({ icons })
  for (const b of all('button[aria-label]')) b.title = b.getAttribute('aria-label')!
  for (const b of all('button[data-fill]')) {
    press(b, b.dataset.fill === prefs.fill)
    b.onclick = () => {
      prefs.fill = b.dataset.fill as Fill
      for (const option of all('button[data-fill]')) press(option, option === b)
      syncEngine()
      remember()
    }
  }
  field('snap').checked = prefs.snap
  field('snap').onchange = () => {
    prefs.snap = field('snap').checked
    syncEngine()
    remember()
  }
  for (const opt of ['pressure', 'finger'] as const) {
    field(opt).checked = prefs[opt]
    field(opt).onchange = () => {
      prefs[opt] = field(opt).checked
      if (opt === 'finger') prefs.auto = false
      else syncEngine()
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
      engine.setPaper(prefs.paper)
    }
  }
  btn('focus').onclick = () => {
    closePanels()
    unselect()
    const on = document.body.classList.toggle('focus')
    const b = btn('focus')
    b.title = on ? 'Show tools' : 'Hide tools'
    b.setAttribute('aria-label', b.title)
    b.replaceChildren(createElement(on ? Minimize : Maximize, { class: 'lucide' }))
  }
  choose('pen')
}
