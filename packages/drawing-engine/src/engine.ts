import { defineBrush, watercolour, validateBrush, type BrushDefinition } from './brushes.js'
import { Board, bounds, type Item, type Edit, type Paper } from './board.js'
import {
  Trace,
  world,
  zoomAt,
  clamp,
  distance,
  type Camera,
  type Point,
  type Sample,
  type Brush,
  type BrushTip,
} from './ink.js'
import { figure, isFigureKind, type FigureKind, type Fill } from './figures.js'
import { listen, type Gesture } from './input.js'
import { Renderer } from './gl/renderer.js'

export type ToolName = 'pen' | 'pencil' | 'marker' | BrushTip | FigureKind | 'hand' | 'eraser'
export type DrawingEvent = 'tool' | 'edit' | 'dispose'
export type ToolOptions = {
  tool: ToolName
  preset?: BrushDefinition
  colour?: string
  width?: number
  opacity?: number
  pressure?: boolean
  fill?: Fill
  snap?: boolean
}
export type DrawingSnapshot = { items: Item[]; camera: Camera; paper: Paper }
export interface DrawingOptions extends Partial<DrawingSnapshot> {
  /** An optional shared scene model. Supply this or items. */
  board?: Board
  images?: WeakMap<ArrayBuffer, HTMLImageElement>
  tool?: ToolOptions | BrushDefinition
  /** Return false to decline a contact, or a gesture to handle it in the host. */
  onStart?: (event: PointerEvent) => ToolOptions | BrushDefinition | Gesture | false | undefined
  onChange?: (edit: Edit) => void
  onRender?: (camera: Camera, previewing: boolean) => void
  onNavigate?: () => void
  onViewEnd?: () => void
  onEraser?: (point: Point | null, diameter: number) => void
  onContext?: (state: 'ready' | 'lost' | 'error', error?: unknown) => void
  onImageError?: (error: unknown) => void
}
export function defaultBrush(tool: ToolName): Brush {
  const base = { colour: '#232725', width: 2.5, opacity: 1 }
  switch (tool) {
    case 'watercolour':
      return { ...watercolour }
    case 'pen':
      return { ...base, width: 2.25 }
    case 'pencil':
      return { ...base, width: 1.75, opacity: 0.68 }
    case 'marker':
      return { colour: '#ffd749', width: 18, opacity: 0.4 }
    case 'eraser':
      return { colour: '#73857e', width: 24, opacity: 1 }
    case 'brush':
      return { ...base, tip: tool, width: 12 }
    case 'monoline':
      return { ...base, tip: tool, width: 4 }
    case 'soft':
      return { ...base, tip: tool, width: 48, opacity: 0.44 }
    case 'charcoal':
      return { ...base, tip: tool, width: 16, opacity: 0.88 }
    default:
      return base
  }
}
function resolveTool(choice: ToolOptions | BrushDefinition): ToolOptions {
  if ('id' in choice) {
    const preset = defineBrush(choice)
    return { tool: preset.tip, preset }
  }
  if (choice.preset) {
    if (choice.preset.tip !== choice.tool)
      throw new TypeError('Preset and tool must use the same tip')
    return { ...choice, preset: defineBrush(choice.preset) }
  }
  return { ...choice }
}
function brushOf(style: ToolOptions): Brush {
  const brush = style.preset ? { ...style.preset } : defaultBrush(style.tool)
  if (style.colour !== undefined) brush.colour = style.colour
  if (style.width !== undefined) brush.width = style.width
  if (style.opacity !== undefined) brush.opacity = style.opacity
  validateBrush(brush)
  return brush
}
function validateCamera(c: Camera) {
  if (![c.x, c.y, c.zoom].every(Number.isFinite) || c.zoom < 0.125 || c.zoom > 8)
    throw new RangeError('Invalid camera')
}
/** Mount a self-contained, interactive WebGL 2 drawing surface on a CSS-sized canvas. */
export function createDrawing(canvas: HTMLCanvasElement, options: DrawingOptions = {}) {
  const board = options.board ?? new Board(options.items)
  const camera = options.camera ?? { x: 0, y: 0, zoom: 1 }
  validateCamera(camera)
  let paper = options.paper ?? 'blank'
  let active = resolveTool(options.tool ?? { tool: 'pen' })
  brushOf(active)
  const listeners = new Set<(event: DrawingEvent) => void>()
  function notify(event: DrawingEvent) {
    for (const listener of listeners) listener(event)
  }
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: false,
    desynchronized: true,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: true,
    premultipliedAlpha: true,
  })
  if (!gl) throw Error('WebGL 2 is unavailable')
  const images = options.images ?? new WeakMap<ArrayBuffer, HTMLImageElement>()
  const loading = new WeakMap<ArrayBuffer, Promise<void>>()
  let renderer: Renderer | undefined = new Renderer(gl, board, images)
  let frame = 0,
    dirty = true,
    destroyed = false,
    sized = false
  let trace: Trace | undefined,
    floating: Item[] = []
  const omitted = new Set<Item>()
  const previousTouch = canvas.style.touchAction
  canvas.style.touchAction = 'none'
  function draw() {
    frame = 0
    if (!renderer || !sized || gl?.isContextLost()) return
    if (dirty) {
      renderer.draw(camera, paper, omitted)
      dirty = false
      options.onRender?.(camera, !!floating.length)
    }
    if (trace) renderer.preview(trace)
    else if (floating.length) renderer.previewObjects(floating)
  }
  function request() {
    if (!frame && !destroyed) frame = requestAnimationFrame(draw)
  }
  function redraw() {
    dirty = true
    request()
  }
  function hide(items: Item[]) {
    renderer?.invalidate([...omitted, ...items])
    omitted.clear()
    for (const item of items) omitted.add(item)
    redraw()
  }
  function float(items: Item[]) {
    const clear = floating.length && !items.length
    floating = items
    if (clear) redraw()
    else request()
  }
  async function loadImage(item: Item) {
    if (item.kind !== 'image' || images.has(item.bytes)) return
    let task = loading.get(item.bytes)
    if (!task) {
      const img = new Image(),
        url = URL.createObjectURL(new Blob([item.bytes], { type: item.mime }))
      img.src = url
      task = img
        .decode()
        .then(() => {
          images.set(item.bytes, img)
        })
        .finally(() => {
          URL.revokeObjectURL(url)
          loading.delete(item.bytes)
        })
      loading.set(item.bytes, task)
    }
    await task
    if (!destroyed) {
      renderer?.invalidate([item])
      redraw()
    }
  }
  function prepare(items: Item[]) {
    for (const item of items)
      if (item.kind === 'image') void loadImage(item).catch((e) => options.onImageError?.(e))
  }
  function apply(change: Edit | undefined, fresh = false) {
    if (!change) return
    if (fresh && !dirty && renderer && sized && !gl?.isContextLost())
      renderer.append(change.after[0])
    else {
      renderer?.invalidate([...change.before, ...change.after])
      prepare(change.after)
      redraw()
    }
    notify('edit')
    options.onChange?.(change)
    return change
  }
  function edit(before: Item[], after: Item[]) {
    return apply(board.edit(before, after))
  }
  function addPath(g: Trace) {
    const path = g.finish()
    const item: Item = { ...board.id(), ...bounds(path.parts), kind: 'ink', ...path }
    apply(board.edit([], [item]), true)
    return item
  }
  function resize() {
    if (!renderer || gl?.isContextLost()) return
    input.measure()
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    sized = w > 0 && h > 0
    if (!sized) return
    renderer.resize(w, h)
    redraw()
  }
  function viewChanged() {
    options.onNavigate?.()
    redraw()
  }
  const xy = (e: PointerEvent): Point => input.pos(e)
  const position = (e: PointerEvent) => world(camera, xy(e))
  function moveBoard(e: PointerEvent): Gesture {
    const start = position(e)
    return {
      sample(p) {
        zoomAt(camera, start, xy(p), camera.zoom)
        viewChanged()
      },
      end() {
        options.onViewEnd?.()
      },
    }
  }
  function eraser(diameter: number): Gesture {
    let last: Point | undefined
    function erase(p: Point) {
      for (const s of board.at(p, diameter / (2 * camera.zoom))) {
        if (s.kind !== 'ink' || omitted.has(s)) continue
        omitted.add(s)
        renderer?.invalidate([s])
        redraw()
      }
    }
    return {
      sample(e) {
        options.onEraser?.(xy(e), diameter)
        const p = position(e)
        if (!last) erase(p)
        else {
          const count = clamp(
            Math.ceil((distance(last, p) * camera.zoom) / Math.max(1, diameter / 4)),
            1,
            2048,
          )
          for (let i = 1; i <= count; i++)
            erase({
              x: last.x + ((p.x - last.x) * i) / count,
              y: last.y + ((p.y - last.y) * i) / count,
            })
        }
        last = p
      },
      end(cancel) {
        options.onEraser?.(null, diameter)
        const removed = [...omitted]
        if (!removed.length) return
        hide([])
        if (!cancel) apply(board.edit(removed, []))
      },
    }
  }
  function write(e: PointerEvent, style: ToolOptions, brush: Brush): Gesture {
    const g = (trace = new Trace(brush, camera.zoom))
    const points = g.points
    const pressure = e.pointerType === 'pen' && style.pressure !== false && style.tool !== 'marker'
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
        const sample: Sample = { ...p, p: prev ? prev.p + mix * (force - prev.p) : force }
        if (brush.id !== undefined) {
          sample.time = event.timeStamp
          if (event.pointerType === 'pen') {
            sample.tiltX = event.tiltX
            sample.tiltY = event.tiltY
          }
        }
        g.add(sample)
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
        addPath(g)
      },
    }
  }
  function drawFigure(e: PointerEvent, kind: FigureKind, opts: ToolOptions, style: Brush): Gesture {
    const origin = position(e)
    const id = board.id()
    let preview: Item | undefined
    return {
      cancelOnInterrupt: true,
      sample(event) {
        const object = figure(
          kind,
          origin,
          position(event),
          style,
          opts.fill ?? 'none',
          opts.snap || event.shiftKey,
          camera.zoom,
        )
        if (!object && !preview) return
        preview = object ? { ...id, ...object } : undefined
        float(preview ? [preview] : [])
      },
      end(cancel) {
        float([])
        if (preview && !cancel) edit([], [preview])
      },
    }
  }

  const input = listen(canvas, {
    camera,
    start(e) {
      if (!renderer || !sized) return
      const choice = options.onStart?.(e)
      if (choice === false) return
      if (choice && 'sample' in choice) return choice
      const style = choice ? resolveTool(choice) : active
      if (e.button === 1 || style.tool === 'hand') return moveBoard(e)
      if (e.pointerType === 'pen' && (e.button === 5 || e.buttons & 32) && style.tool !== 'eraser')
        return eraser(24)
      const brush = brushOf(style)
      if (style.tool === 'eraser') return eraser(brush.width)
      if (isFigureKind(style.tool)) return drawFigure(e, style.tool, style, brush)
      return write(e, style, brush)
    },
    navigate: viewChanged,
    save: () => options.onViewEnd?.(),
  })
  function lost(event: Event) {
    event.preventDefault()
    renderer = undefined
    input.finish()
    options.onContext?.('lost')
  }
  function restored() {
    try {
      renderer = new Renderer(gl!, board, images)
      resize()
      flush()
      options.onContext?.('ready')
    } catch (error) {
      renderer = undefined
      options.onContext?.('error', error)
    }
  }
  function flush() {
    cancelAnimationFrame(frame)
    draw()
  }
  const observer = new ResizeObserver(resize)
  function dispose() {
    if (destroyed) return
    destroyed = true
    observer.disconnect()
    window.removeEventListener('resize', resize)
    canvas.removeEventListener('webglcontextlost', lost)
    canvas.removeEventListener('webglcontextrestored', restored)
    input.destroy()
    cancelAnimationFrame(frame)
    canvas.style.touchAction = previousTouch
    renderer?.dispose()
    renderer = undefined
    notify('dispose')
    listeners.clear()
  }
  try {
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', restored)
    observer.observe(canvas)
    window.addEventListener('resize', resize)
    resize()
    flush()
    prepare(board.all())
  } catch (error) {
    dispose()
    throw error
  }

  function subscribe(listener: (event: DrawingEvent) => void) {
    if (destroyed) throw new Error('Drawing has been disposed')
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
  function setBrush(
    patch: Pick<ToolOptions, 'width' | 'colour' | 'opacity' | 'pressure'> | BrushDefinition,
  ) {
    if ('id' in patch) return setTool(patch)
    setTool(active.tool, { ...active, ...patch })
  }
  function setTool(tool: ToolName | BrushDefinition, settings: Omit<ToolOptions, 'tool'> = {}) {
    const next = resolveTool(
      typeof tool === 'string'
        ? { ...settings, tool }
        : { ...settings, tool: tool.tip, preset: tool },
    )
    const brush = brushOf(next)
    renderer?.prepareBrush(brush)
    input.finish()
    active = next
    notify('tool')
  }
  function addStroke(samples: readonly Sample[], style: ToolOptions | BrushDefinition = active) {
    if (!samples.length) return
    const resolved = resolveTool(style)
    const pen = new Trace(brushOf(resolved), camera.zoom)
    for (const p of samples) {
      if (![p.x, p.y, p.p, p.time ?? 0, p.tiltX ?? 0, p.tiltY ?? 0].every(Number.isFinite))
        throw new TypeError('Invalid sample')
      pen.add({ ...p, p: resolved.pressure === false ? 0.5 : clamp(p.p, 0, 1) })
    }
    input.finish()
    return addPath(pen)
  }
  function addFigure(
    kind: FigureKind,
    from: Point,
    to: Point,
    settings: Omit<ToolOptions, 'tool' | 'preset'> = {},
  ) {
    if (![from.x, from.y, to.x, to.y].every(Number.isFinite))
      throw new TypeError('Invalid coordinates')
    const shape = figure(
      kind,
      { ...from },
      { ...to },
      brushOf({ ...settings, tool: kind }),
      settings.fill ?? 'none',
      !!settings.snap,
      camera.zoom,
    )
    if (!shape) return
    input.finish()
    const item: Item = { ...board.id(), ...shape }
    edit([], [item])
    return item
  }
  async function exportPNG() {
    input.finish()
    await Promise.all(board.all().map(loadImage))
    if (!renderer || !sized) throw new Error('Drawing surface unavailable')
    const out = renderer.export(paper)
    if (!out) throw new Error('The board is empty')
    try {
      return await new Promise<Blob>((ok, fail) =>
        out.toBlob((data) => (data ? ok(data) : fail(Error('PNG encoding failed'))), 'image/png'),
      )
    } finally {
      out.width = out.height = 0
    }
  }
  return {
    board,
    camera,
    get tool(): Readonly<ToolOptions> {
      return { ...active }
    },
    get brush(): Readonly<Brush> {
      return brushOf(active)
    },
    subscribe,
    on(event: 'toolChanged', listener: (tool: Readonly<ToolOptions>) => void) {
      if (event !== 'toolChanged') throw new RangeError('Unknown drawing event')
      return subscribe((name) => {
        if (name === 'tool') listener({ ...active })
      })
    },
    setBrush,
    setColour(colour: string) {
      setBrush({ colour })
    },
    setThickness(width: number) {
      setBrush({ width })
    },
    setOpacity(opacity: number) {
      setBrush({ opacity })
    },
    setTool,
    addStroke,
    addFigure,
    edit,
    get busy() {
      return input.busy
    },
    get paper() {
      return paper
    },
    get canUndo() {
      return board.undoable
    },
    get canRedo() {
      return board.redoable
    },
    setPaper(value: Paper) {
      paper = value
      redraw()
    },
    setView(view: Camera) {
      validateCamera(view)
      input.finish()
      Object.assign(camera, view)
      viewChanged()
      options.onViewEnd?.()
    },
    zoomTo(
      scale: number,
      anchor: Point = { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 },
    ) {
      if (![scale, anchor.x, anchor.y].every(Number.isFinite)) throw new TypeError('Invalid zoom')
      input.finish()
      zoomAt(camera, world(camera, anchor), anchor, scale)
      viewChanged()
      options.onViewEnd?.()
    },
    snapshot(): DrawingSnapshot {
      return structuredClone({ items: board.all(), paper, camera })
    },
    hitTest(p: Point, radius = 6 / camera.zoom) {
      return board.at(p, radius)
    },
    undo() {
      input.finish()
      return apply(board.undo())
    },
    redo() {
      input.finish()
      return apply(board.redo())
    },
    clear() {
      input.finish()
      const items = board.all()
      if (items.length) return edit(items, [])
    },
    finish: input.finish,
    hide,
    float,
    redraw,
    resize,
    flush,
    exportPNG,
    dispose,
  }
}
export type Drawing = ReturnType<typeof createDrawing>
