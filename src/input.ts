import { distance, world, zoomAt, type Camera, type Point } from './ink.ts'

export type Gesture = {
  sample: (p: PointerEvent) => void
  preview?: (event: PointerEvent) => void
  end: (cancel: boolean) => void
}
type Host = {
  start: (event: PointerEvent) => Gesture | undefined
  camera: Camera
  navigate: () => void
  save: () => void
}
const pos = (e: PointerEvent | Touch | WheelEvent) => ({ x: e.clientX, y: e.clientY })
const pressed = (e: PointerEvent) => e.pressure > 0 && !!(e.buttons & 33)

// Safari may deliver a suffix of the previous Pencil batch again. Keep
// genuine turns even when consecutive samples share a rounded timestamp.
function overlap(previous: PointerEvent[], batch: PointerEvent[]) {
  const last = previous.at(-1)
  if (!last || batch[0].timeStamp > last.timeStamp) return 0
  let start = 0
  while (start < batch.length && batch[start].timeStamp < last.timeStamp) start++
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

export function listen(canvas: HTMLCanvasElement, host: Host) {
  const c = host.camera
  let active: { id: number; kind: string; gesture: Gesture; previous: PointerEvent[] } | undefined
  let ignoreUntil = 0
  const fingers = new Map<number, Point>()
  let nativeTouches = false
  let pan: { anchor: Point; span: number; zoom: number } | undefined
  function finish(cancel = false) {
    if (!active) return
    const { gesture, kind } = active
    active = undefined
    if (kind === 'pen') ignoreUntil = performance.now() + 240
    gesture.end(cancel)
  }
  function reset() {
    fingers.clear()
    pan = undefined
    nativeTouches = false
  }
  function gestureCentre() {
    const [a, b] = fingers.values()
    if (!b) return { centre: a, span: 0 }
    return { centre: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, span: distance(a, b) }
  }
  function anchor() {
    if (!fingers.size) {
      pan = undefined
      return
    }
    const { centre, span } = gestureCentre()
    pan = { anchor: world(c, centre), span, zoom: c.zoom }
  }
  function navigate() {
    if (!pan) return
    const { centre, span } = gestureCentre()
    zoomAt(c, pan.anchor, centre, pan.zoom * (pan.span ? span / pan.span : 1))
    host.navigate()
  }
  function contacts(e: TouchEvent) {
    if (e.cancelable) e.preventDefault()
    if (active && active.kind !== 'touch') return
    const direct = Array.from(e.targetTouches).filter(
      (t) => !('touchType' in t) || t.touchType !== 'stylus',
    )
    if (!nativeTouches) {
      if (direct.length < 2) return
      finish(true)
      reset()
      nativeTouches = true
    }
    if (!direct.length) {
      reset()
      host.save()
      return
    }
    const changed = direct.length !== fingers.size || direct.some((t) => !fingers.has(t.identifier))
    if (changed) fingers.clear()
    for (const t of direct) fingers.set(t.identifier, pos(t))
    if (changed) anchor()
    else navigate()
  }
  for (const name of ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const)
    canvas.addEventListener(name, contacts, { passive: false })

  function start(e: PointerEvent) {
    e.preventDefault()
    const touch = e.pointerType === 'touch',
      pen = e.pointerType === 'pen'
    if (pen) {
      finish(active?.kind === 'touch')
      reset()
    } else if (nativeTouches || (!touch && e.button !== 0 && e.button !== 1)) return
    if (touch) {
      if (active && active.kind !== 'touch') return
      fingers.set(e.pointerId, pos(e))
      if (fingers.size > 1 || pan) {
        finish(true)
        anchor()
        return
      }
      if (performance.now() < ignoreUntil || Math.max(e.width, e.height) > 55) return
    }
    if (active) return
    if (e.isTrusted) {
      try {
        canvas.setPointerCapture(e.pointerId)
      } catch {
        /* A short contact may already have ended. */
      }
    }
    const action = host.start(e)
    if (!action) return
    active = { id: e.pointerId, kind: e.pointerType, gesture: action, previous: [] }
    if (e.type === 'pointerdown') {
      active.previous = [e]
      action.sample(e)
      action.preview?.(e)
    }
  }
  canvas.addEventListener('pointerdown', start)
  canvas.addEventListener('pointermove', (e) => {
    const recover = e.pointerType === 'pen' && pressed(e) && (!active || active.kind === 'touch')
    if (recover) start(e)
    if (nativeTouches) return
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, pos(e))
    if (active?.id !== e.pointerId) {
      if (pan && fingers.has(e.pointerId)) navigate()
      return
    }
    if (active.kind === 'pen' && !e.buttons && !e.pressure) {
      finish()
      return
    }
    const samples = e.getCoalescedEvents?.()
    const batch = samples?.length ? samples : [e]
    if (batch.some((v, i) => i > 0 && batch[i - 1].timeStamp > v.timeStamp))
      batch.sort((a, b) => a.timeStamp - b.timeStamp)
    const skip = overlap(active.previous, batch)
    if (skip === batch.length) return
    active.previous = batch
    let added = false
    for (let i = skip; i < batch.length; i++) {
      if (recover && !pressed(batch[i])) continue
      active.gesture.sample(batch[i])
      added = true
    }
    if (recover && !added) active.gesture.sample(e)
    active.gesture.preview?.(e)
  })
  function end(e: PointerEvent) {
    if (nativeTouches) return
    if (active?.id === e.pointerId) {
      if (e.type === 'pointerup') active.gesture.sample(e)
      finish(e.type === 'pointercancel' && active.kind !== 'pen')
    }
    if (fingers.delete(e.pointerId) && pan) {
      anchor()
      host.save()
    }
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    canvas.addEventListener(name, end)
  for (const name of ['pointerup', 'pointercancel'] as const)
    window.addEventListener(
      name,
      (e) => {
        if (e.target !== canvas && (active?.id === e.pointerId || fingers.has(e.pointerId))) end(e)
      },
      true,
    )
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      if (active) return
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1
      if (e.ctrlKey || e.metaKey)
        zoomAt(c, world(c, pos(e)), pos(e), c.zoom * Math.exp(-unit * e.deltaY * 0.008))
      else {
        c.x += (unit * e.deltaX) / c.zoom
        c.y += (unit * e.deltaY) / c.zoom
      }
      host.navigate()
      host.save()
    },
    { passive: false },
  )
  canvas.oncontextmenu = (e) => e.preventDefault()
  function suspend() {
    finish()
    reset()
    host.save()
  }
  window.addEventListener('blur', suspend)
  window.addEventListener('pagehide', suspend)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) suspend()
  })
  return {
    finish,
    get busy() {
      return !!active || !!pan
    },
  }
}
