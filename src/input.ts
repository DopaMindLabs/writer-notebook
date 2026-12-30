import {
  clamp,
  finish,
  touches,
  world,
  zoomAt,
  type Camera,
  type Notebook,
  type Sample,
  type Stroke,
  type Point,
  type Pen,
  type Tool,
  type Change,
} from './ink.ts'

export interface Nib {
  colour: string
  width: number
}
export interface WritingSettings {
  tool: Tool
  nibs: Record<Pen, Nib>
  pressure: boolean
  penOnly: boolean
}
interface Options {
  canvas: HTMLCanvasElement
  camera: Camera
  settings: WritingSettings
  book: Notebook
  commit: (change: Change) => void
  refresh: (sheet: boolean) => void
  invalidate: (box: Stroke) => void
  hidePanels: () => boolean
  remember: () => void
  onStylus: () => void
}

type Gesture = {
  id: number
  kind: string
  tool: Pen | 'eraser'
  points: Sample[]
  colour: string
  width: number
}
function pos(e: PointerEvent | WheelEvent | Touch) {
  return { x: e.clientX, y: e.clientY }
}

export function attachInput(opts: Options) {
  const { canvas, camera, settings, book } = opts
  const rubber = document.querySelector<HTMLElement>('#rubber')!
  const omitted = new Set<Stroke>()
  const fingers = new Map<number, Point>()
  let active: Gesture | undefined
  let navigation: { anchor: Point; span: number; zoom: number } | undefined
  let touchNavigation = false
  let ignoreTouchUntil = 0
  let space = false
  let sawStylus = false

  function measure() {
    const [a, b] = fingers.values()
    return !b
      ? { centre: a, span: 0 }
      : {
          centre: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
          span: Math.hypot(a.x - b.x, a.y - b.y),
        }
  }
  function panStart() {
    if (!fingers.size) {
      navigation = undefined
      return
    }
    const { centre, span } = measure()
    navigation = { anchor: world(camera, centre), span, zoom: camera.zoom }
  }
  function panMove() {
    if (!navigation) return
    const { centre, span } = measure()
    const factor = navigation.span ? span / navigation.span : 1
    zoomAt(camera, navigation.anchor, centre, navigation.zoom * factor)
    opts.refresh(true)
  }
  function resetNavigation() {
    fingers.clear()
    navigation = undefined
    touchNavigation = false
  }
  function erase(p: Point) {
    const r = 12 / camera.zoom
    for (const s of book.index.search({
      minX: p.x - r,
      minY: p.y - r,
      maxX: p.x + r,
      maxY: p.y + r,
    })) {
      if (!omitted.has(s) && touches(s, p, r)) {
        omitted.add(s)
        opts.invalidate(s)
      }
    }
  }
  function sample(e: PointerEvent) {
    if (!active) return
    const points = active.points,
      last = points.at(-1),
      p = world(camera, pos(e))
    const distance = last ? Math.hypot(last.x - p.x, last.y - p.y) * camera.zoom : Infinity
    if (active.tool === 'eraser') {
      rubber.hidden = false
      rubber.style.left = e.clientX + 'px'
      rubber.style.top = e.clientY + 'px'
      const steps = last ? clamp(Math.ceil(distance / 6), 1, 256) : 1
      for (let i = 1; i <= steps; i++) {
        erase(
          last
            ? { x: last.x + ((p.x - last.x) * i) / steps, y: last.y + ((p.y - last.y) * i) / steps }
            : p,
        )
      }
      points[0] = { ...p, p: 0.5 }
      return
    }
    if (distance < 0.15) return
    const pressure =
      settings.pressure && active.kind === 'pen'
        ? e.pressure > 0
          ? clamp(e.pressure, 0.01, 1)
          : (last?.p ?? 0.35)
        : 0.5
    points.push({ ...p, p: last ? 0.65 * pressure + 0.35 * last.p : pressure })
  }
  function finishGesture(cancel = false) {
    const g = active
    if (!g) return
    active = undefined
    rubber.hidden = true
    if (g.kind === 'pen') ignoreTouchUntil = performance.now() + 280
    if (g.tool === 'eraser') {
      const remove = [...omitted]
      omitted.clear()
      if (cancel) remove.forEach(opts.invalidate)
      else if (remove.length) opts.commit(book.edit({ add: [], remove }))
    } else if (!cancel && g.points.length) {
      const s = finish(book.allocateId(), g.tool, g.colour, g.width, g.points)
      opts.commit(book.edit({ add: [s], remove: [] }))
    }
    opts.refresh(true)
  }
  // Use the full touch list for a pinch, even if Safari cancels a pointer.
  // Touch identifiers and pointer IDs are separate. Only one stream owns the
  // camera until the last finger lifts, so a move can never zoom twice.
  function handleTouches(e: TouchEvent) {
    if (active && active.kind !== 'touch') return
    if (!touchNavigation && e.targetTouches.length < 2) return
    const contacts = Array.from(e.targetTouches).filter(
      (t) => !('touchType' in t) || t.touchType !== 'stylus',
    )
    if (!touchNavigation) {
      if (contacts.length < 2) return
      opts.hidePanels()
      finishGesture(true)
      fingers.clear()
      touchNavigation = true
    }
    if (e.cancelable) e.preventDefault()
    if (!contacts.length) {
      resetNavigation()
      opts.remember()
      return
    }
    const changed =
      fingers.size !== contacts.length || contacts.some((t) => !fingers.has(t.identifier))
    if (changed) fingers.clear()
    for (const t of contacts) fingers.set(t.identifier, pos(t))
    if (changed) panStart()
    else panMove()
  }
  for (const name of ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const)
    canvas.addEventListener(name, handleTouches, { passive: false })

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    const pen = e.pointerType === 'pen',
      touch = e.pointerType === 'touch'
    if (touchNavigation && !pen) return
    const dismissed = opts.hidePanels()
    if (dismissed && !pen && !touch) return
    if (!pen && !touch && e.button !== 0 && e.button !== 1) return
    if (pen) {
      if (active?.kind === 'touch') finishGesture(true)
      resetNavigation()
      if (!sawStylus) {
        sawStylus = true
        opts.onStylus()
      }
    }
    if (active && !(touch && active.kind === 'touch')) return
    if (touch) {
      // Suppress accidental single touches without losing the first half of a pinch.
      fingers.set(e.pointerId, pos(e))
      if (
        fingers.size === 1 &&
        (dismissed || performance.now() < ignoreTouchUntil || Math.max(e.width, e.height) > 55)
      )
        return
    } else if (e.isTrusted) canvas.setPointerCapture(e.pointerId)
    if (
      space ||
      e.button === 1 ||
      settings.tool === 'hand' ||
      (touch && (settings.penOnly || fingers.size > 1 || navigation))
    ) {
      if (active) finishGesture(true)
      fingers.set(e.pointerId, pos(e))
      panStart()
      return
    }
    const tool = pen && (e.button === 5 || e.buttons & 32) ? 'eraser' : settings.tool
    const ink = tool === 'eraser' ? settings.nibs.pen : settings.nibs[tool]
    active = { id: e.pointerId, kind: e.pointerType, tool, points: [], ...ink }
    sample(e)
    opts.refresh(tool === 'eraser')
  })
  canvas.addEventListener('pointermove', (e) => {
    if (touchNavigation) return
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, pos(e))
    if (active?.id === e.pointerId) {
      const events = e.getCoalescedEvents?.() ?? []
      for (const input of events) sample(input)
      sample(e)
      opts.refresh(active.tool === 'eraser')
      return
    }
    if (fingers.has(e.pointerId)) panMove()
  })
  function end(e: PointerEvent) {
    if (touchNavigation) return
    if (e.pointerId === active?.id) {
      if (e.type === 'pointerup') sample(e)
      finishGesture(e.type === 'pointercancel' && e.pointerType !== 'pen')
    }
    if (fingers.delete(e.pointerId) && navigation) {
      panStart()
      opts.remember()
    }
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    canvas.addEventListener(name, end)
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      if (active) return
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1
      if (e.ctrlKey || e.metaKey) {
        zoomAt(
          camera,
          world(camera, pos(e)),
          pos(e),
          camera.zoom * Math.exp(-unit * e.deltaY * 0.008),
        )
      } else {
        camera.x += (unit * e.deltaX) / camera.zoom
        camera.y += (unit * e.deltaY) / camera.zoom
      }
      opts.remember()
      opts.refresh(true)
    },
    { passive: false },
  )
  canvas.oncontextmenu = (e) => e.preventDefault()
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && e.target === document.body) {
      e.preventDefault()
      space = true
      canvas.classList.add('move')
    }
  })
  function releaseSpace() {
    space = false
    canvas.classList.toggle('move', settings.tool === 'hand')
  }
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') releaseSpace()
  })
  function suspend() {
    finishGesture()
    resetNavigation()
    releaseSpace()
    opts.remember()
  }
  window.addEventListener('blur', suspend)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) suspend()
  })
  return {
    omitted,
    finish: () => finishGesture(),
    get busy() {
      return !!active
    },
    get ink() {
      return active && active.tool !== 'eraser'
        ? { points: active.points, pen: active.tool, colour: active.colour, width: active.width }
        : undefined
    },
  }
}
