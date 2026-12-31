import {
  frameStats,
  geometry,
  sampleLine,
  speeds,
  examples,
  type Example,
  type Sample,
} from './trace.ts'

const rows = [...document.querySelectorAll<HTMLElement>('.row')]
const stylus = document.getElementById('stylus')!
const speed = document.getElementById('speed')!
const pressure = document.getElementById('pressure')!

function placement(row: HTMLElement, lineWidth: number) {
  const box = row.querySelector('.track')!.getBoundingClientRect()
  const scale = Math.min(box.width / lineWidth, box.height / 105, 2.3)
  return { x: box.x, y: box.y + box.height * 0.6 - 1, scale }
}

export function replay(
  canvas: HTMLCanvasElement,
  example: Example,
  committed: () => number,
  complete: () => void,
) {
  const { strokes, width } = examples[example]
  const traces = geometry(strokes)
  const lines = speeds.map((speed) => sampleLine(traces, speed))
  const liftsPerLine = traces.length
  const positions = rows.map((row) => placement(row, width))
  let index = 0,
    cursor = 0,
    elapsed = -300,
    startCount = committed()
  let previous = 0,
    lastDisplay = -Infinity,
    raf = 0,
    measure = false
  let gaps: number[] = []
  const resetMeters = () => {
    stylus.hidden = true
    speed.textContent = pressure.textContent = '0'
  }

  function pointer(s: Sample) {
    const { x, y, scale } = positions[index]
    const event = new PointerEvent('pointer' + s.type, {
      pointerType: 'pen',
      pointerId: 7,
      isPrimary: true,
      clientX: x + s.x * scale,
      clientY: y + s.y * scale,
      pressure: s.p,
      buttons: s.type === 'up' ? 0 : 1,
      button: s.type === 'move' ? -1 : 0,
      bubbles: true,
      cancelable: true,
    })
    Object.defineProperty(event, 'timeStamp', { value: previous - elapsed + s.t })
    return event
  }

  // Deliver every sample due by this frame. A delayed frame gets a bigger
  // batch. Never coalesce across a lift, even if a tap fits in one frame.
  function deliver(line: Sample[]) {
    const before = cursor
    while (cursor < line.length && line[cursor].t <= elapsed) {
      let event = pointer(line[cursor++])
      if (event.type === 'pointermove') {
        const batch = [event]
        while (line[cursor].type === 'move' && line[cursor].t <= elapsed) {
          event = pointer(line[cursor++])
          batch.push(event)
        }
        Object.defineProperty(event, 'getCoalescedEvents', { value: () => batch })
      }
      canvas.dispatchEvent(event)
    }
    return cursor > before
  }

  function showTip(line: Sample[]) {
    const { x, y, scale } = positions[index]
    const a = line[cursor - 1],
      b = line[cursor]
    let px = a.x,
      py = a.y,
      lift = 0
    if (a.type === 'up' && b) {
      const t = (elapsed - a.t) / (b.t - a.t)
      const u = t * t * (3 - 2 * t)
      lift = 12 * Math.sin(t * Math.PI)
      px += u * (b.x - px)
      py += u * (b.y - py)
    }
    stylus.hidden = !b
    stylus.style.transform = `translate3d(${x + scale * px + lift}px,${y + scale * py - 11 - lift}px,0)`
    if (elapsed - lastDisplay < 90) return
    lastDisplay = elapsed
    const prev = line[cursor - 2]
    const v = a.type === 'move' ? Math.hypot(a.x - prev.x, a.y - prev.y) / (a.t - prev.t) : 0
    speed.textContent = String(Math.round(1000 * scale * v))
    pressure.textContent = String(Math.round(a.p * 100))
  }

  function tick(now: number) {
    if (previous) {
      if (measure) gaps.push(now - previous)
      elapsed += now - previous
    }
    previous = now
    const line = lines[index]
    const row = rows[index]
    if (cursor === line.length) {
      // The final lift needs the following frame interval too.
      const stats = frameStats(gaps)
      const strokes = committed() - startCount
      const result = row.querySelector('output')!
      result.textContent = `${strokes}/${liftsPerLine} strokes · p95 ${stats.p95} ms · peak ${stats.max} ms`
      result.dataset.stats = JSON.stringify({ ...stats, strokes, samples: line.length })
      row.classList.remove('active')
      resetMeters()
      if (++index === lines.length) {
        complete()
        return
      }
      startCount = committed()
      cursor = 0
      gaps = []
      measure = false
      elapsed = -350
      lastDisplay = -Infinity
    } else if (elapsed >= 0) {
      if (!cursor) row.classList.add('active')
      measure = deliver(line)
      showTip(line)
    }
    raf = requestAnimationFrame(tick)
  }

  return {
    get done() {
      return index === lines.length
    },
    play() {
      previous = 0
      raf = requestAnimationFrame(tick)
    },
    pause() {
      cancelAnimationFrame(raf)
    },
    clear() {
      cancelAnimationFrame(raf)
      resetMeters()
      for (const row of rows) {
        row.classList.remove('active')
        const result = row.querySelector('output')!
        result.textContent = ''
        delete result.dataset.stats
      }
    },
  }
}
