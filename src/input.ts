import {
  clamp,
  finish,
  smoothTail,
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
  // The renderer comparison can supply the same unfiltered samples to both views.
  smoothPen?: boolean
  onPenStroke?: (points: number, skipped: number) => void
  book: Notebook
  commit: (change: Change, freshInk?: Stroke) => void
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
  previous: PointerEvent[]
  skipped: number
  prediction?: Sample
  colour: string
  width: number
}
function pos(e: PointerEvent | WheelEvent | Touch) {
  return { x: e.clientX, y: e.clientY }
}

// A batch can start with the tail of the previous one. Replaying it draws
// a chord back across the curve. Use time, never direction, to trim history.
function replayedPrefix(previous: PointerEvent[], batch: PointerEvent[]) {
  const last = previous.at(-1)
  if (!last || batch[0].timeStamp > last.timeStamp) return 0
  let start = 0
  while (start < batch.length && batch[start].timeStamp < last.timeStamp) start++
  // Several real positions can share a rounded timestamp. Only skip an
  // exact overlap at the boundary, preserving new turns within that tick.
  let end = start
  while (end < batch.length && batch[end].timeStamp === last.timeStamp) end++
  for (let n = Math.min(end - start, previous.length); n > 0; n--) {
    let i = 0
    for (; i < n; i++) {
      const a = previous[previous.length - n + i],
        b = batch[start + i]
      if (a.timeStamp !== b.timeStamp || a.clientX !== b.clientX || a.clientY !== b.clientY) break
    }
    if (i === n) return start + n
  }
  return start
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
  let predictionTimer = 0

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
    // A lift can contribute one last position with zero pressure. Carry the
    // last measured force into the filter, not its already filtered output.
    const raw = e.pressure || (e.type === 'pointerup' ? (active.previous.at(-1)?.pressure ?? 0) : 0)
    const pressure =
      settings.pressure && active.kind === 'pen'
        ? raw > 0
          ? clamp(raw, 0.01, 1)
          : (last?.p ?? 0.35)
        : 0.5
    const mix = 0.32 + 0.33 * Math.min(distance / 5, 1)
    points.push({ ...p, p: last ? last.p + mix * (pressure - last.p) : pressure })
    if (active.kind === 'pen' && opts.smoothPen !== false) smoothTail(points, camera.zoom)
  }
  function move(g: Gesture, e: PointerEvent, recover: boolean) {
    // The parent summarises the batch. Appending it as another point can
    // send the tip back to an earlier position, even with no overlap.
    const events = e.getCoalescedEvents?.()
    const batch = events?.length ? events : [e]
    if (batch.some((p, i) => i > 0 && p.timeStamp < batch[i - 1].timeStamp))
      batch.sort((a, b) => a.timeStamp - b.timeStamp)
    const start = replayedPrefix(g.previous, batch)
    g.skipped += start
    if (start === batch.length) return false
    g.previous = batch
    for (let i = start; i < batch.length; i++) {
      if (!recover || inContact(batch[i])) sample(batch[i])
    }
    // A missed down can leave only hover samples before the pressed parent.
    if (recover && !g.points.length) sample(e)
    return true
  }
  // Limit a browser-supplied prediction to a short forward extension. It is
  // kept outside the samples that are indexed, saved and used for undo.
  function predict(g: Gesture, e: PointerEvent) {
    clearTimeout(predictionTimer)
    g.prediction = undefined
    const next = e.getPredictedEvents?.()[0]
    const a = g.points.at(-2),
      b = g.points.at(-1)
    if (!next || !a || !b) return
    const p = world(camera, pos(next))
    const dx = p.x - b.x,
      dy = p.y - b.y
    const vx = b.x - a.x,
      vy = b.y - a.y
    const distance = Math.hypot(dx, dy),
      step = Math.hypot(vx, vy)
    if (distance * camera.zoom < 0.25 || dx * vx + dy * vy < 0.8 * distance * step) return
    const f = Math.min(
      1,
      8 / Math.max(1, next.timeStamp - e.timeStamp),
      6 / (distance * camera.zoom),
      (2 * step) / distance,
    )
    g.prediction = { x: b.x + dx * f, y: b.y + dy * f, p: b.p }
    predictionTimer = window.setTimeout(() => {
      if (active !== g) return
      g.prediction = undefined
      opts.refresh(false)
    }, 34)
  }
  function finishGesture(cancel = false) {
    const g = active
    if (!g) return
    clearTimeout(predictionTimer)
    active = undefined
    if (g.tool === 'eraser') rubber.hidden = true
    if (g.kind === 'pen') ignoreTouchUntil = performance.now() + 280
    if (g.tool === 'eraser') {
      const remove = [...omitted]
      omitted.clear()
      if (cancel) remove.forEach(opts.invalidate)
      else if (remove.length) opts.commit(book.edit({ add: [], remove }))
      opts.refresh(true)
    } else if (!cancel && g.points.length) {
      const s = finish(book.allocateId(), g.tool, g.colour, g.width, g.points)
      opts.commit(book.edit({ add: [s], remove: [] }), s)
      if (g.kind === 'pen') opts.onPenStroke?.(g.points.length, g.skipped)
    } else opts.refresh(false)
  }
  // Use the full touch list for a pinch, even if Safari cancels a pointer.
  // Touch identifiers and pointer IDs are separate. Only one stream owns the
  // camera until the last finger lifts, so a move can never zoom twice.
  function handleTouches(e: TouchEvent) {
    // Keep rapid neighbouring pen contacts out of native tap gestures. Safari
    // also sends touch events while a pen pointer is active and after its up.
    // Claim them before either early return. The app handles its own pinch.
    if (e.cancelable) e.preventDefault()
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

  function begin(e: PointerEvent) {
    e.preventDefault()
    const pen = e.pointerType === 'pen',
      touch = e.pointerType === 'touch'
    if (touchNavigation && !pen) return
    const dismissed = opts.hidePanels()
    if (dismissed && !pen && !touch) return
    if (!pen && !touch && e.button !== 0 && e.button !== 1) return
    if (pen) {
      // One physical pen has one contact. A fresh down is a new stroke even
      // when the previous up never arrived and the pointer ID was reused.
      if (active) finishGesture(active.kind === 'touch')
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
    } else if (e.isTrusted && !canvas.hasPointerCapture(e.pointerId)) {
      try {
        canvas.setPointerCapture(e.pointerId)
      } catch {
        // A short tap can already have ended. Still draw the delivered samples.
      }
    }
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
    active = {
      id: e.pointerId,
      kind: e.pointerType,
      tool,
      points: [],
      previous: [],
      skipped: 0,
      ...ink,
    }
    if (e.type === 'pointerdown') {
      active.previous.push(e)
      sample(e)
      opts.refresh(tool === 'eraser')
    }
  }
  canvas.addEventListener('pointerdown', begin)
  const inContact = (e: PointerEvent) => e.pressure > 0 && (e.buttons & 33) !== 0
  canvas.addEventListener('pointermove', (e) => {
    // Recover a missing down from actual tip or eraser contact. Never draw
    // through hover positions that preceded the first pressed sample.
    const recover = e.pointerType === 'pen' && !active && !fingers.has(e.pointerId) && inContact(e)
    if (recover) begin(e)
    if (touchNavigation) return
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, pos(e))
    if (active?.id === e.pointerId) {
      if (active.kind === 'pen' && !e.buttons && !e.pressure) {
        finishGesture()
        return
      }
      if (!move(active, e, recover)) return
      if (active.kind === 'pen' && active.tool !== 'eraser') predict(active, e)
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
  // Capture is best effort. A release over the toolbar must also end the stroke.
  for (const name of ['pointerup', 'pointercancel'] as const) {
    window.addEventListener(name, (e) => {
      if (e.target !== canvas && e.pointerId === active?.id) end(e)
    }, true)
  }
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
        ? {
            points: active.points,
            pen: active.tool,
            colour: active.colour,
            width: active.width,
            prediction: active.prediction,
            stylus: active.kind === 'pen',
          }
        : undefined
    },
  }
}
