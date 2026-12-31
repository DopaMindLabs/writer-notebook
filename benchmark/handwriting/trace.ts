// Original centrelines in writing order, with pen-up times in milliseconds.
// Each letter in "logic" gets its own contact so a missing loop is obvious.
type Path = [string, number]
const logic: Path[] = [
  ['M12 -49 C9 -36 2 -12 3 -3 Q3 2 10 -2', 146],
  ['M37 -19 C33 -28 15 -14 17 -4 C19 7 38 -5 37 -19 Q36 -23 32 -21', 104],
  [
    'M66 -18 C65 -28 45 -16 45 -5 C46 5 61 -6 67 -21 C65 -10 57 23 49 25 C40 26 45 12 60 6 Q72 0 76 -7',
    70,
  ],
  ['M86 -20 C83 -12 77 -1 82 0 Q86 1 93 -6', 78],
  ['M90 -31 l0.7 -1.6', 113],
  ['M118 -17 C122 -28 101 -20 99 -7 C97 4 113 2 127 -8', 0],
]
const note: Path[] = [
  ['M1 1 C10 -2 27 -40 37 -48 C42 -53 32 -9 40 -2 Q43 2 50 -5', 78],
  ['M7 -13 Q26 -16 49 -19', 182],
  ['M91 -16 C88 -31 62 -8 71 -1 C76 3 90 -13 94 -22 C91 -14 79 24 83 26 Q85 28 90 14', 72],
  ['M104 -19 C98 -6 99 5 107 -1 Q114 -6 121 -21 C108 10 123 0 135 -19 C125 3 136 3 147 -11', 47],
  [
    'M162 -18 C162 -26 150 -21 146 -10 C140 4 157 3 172 -17 C199 -54 182 -55 176 -37 Q172 -25 165 0',
    53,
  ],
  ['M169 -9 C188 -30 197 -17 170 -10 C180 -13 177 7 196 -4', 98],
  ['M139 -30 l0.7 -1.6', 230],
  ['M218 -18 Q216 -11 211 0 C221 -18 237 -30 230 -11 C224 6 236 0 245 -12', 36],
  [
    'M258 -17 C257 -26 239 -13 243 -3 C248 7 266 -12 258 -18 C250 -22 260 -8 274 -18 Q286 -31 288 -40 C266 1 276 10 298 -11 C312 -23 299 -26 294 -12 C288 4 308 1 320 -10',
    88,
  ],
  ['M267 -24 Q279 -25 296 -27', 105],
  ['M326 0 l0.9 -1.1', 0],
]
export const sampleRate = 240
export const speeds = [0.5, 1, 2]
export const examples = {
  logic: { strokes: logic, width: 130 },
  note: { strokes: note, width: 328 },
}
export type Example = keyof typeof examples

type Point = { x: number; y: number; p: number; t: number }
export type Sample = Point & { type: 'down' | 'move' | 'up' }

export function geometry(strokes: Path[]) {
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  return strokes.map(([d, pause], index) => {
    path.setAttribute('d', d)
    const length = path.getTotalLength()
    const n = Math.max(2, Math.ceil(length * 1.5))
    const points = Array.from({ length: n + 1 }, (_, i) => path.getPointAtLength((length * i) / n))
    return { pause, curve: timeCurve(points, length, index) }
  })
}

// Assign time by distance, not by the Bézier parameter. Ease in and out,
// slow at tight turns and press harder on downstrokes. A tap has dwell time.
function timeCurve(points: { x: number; y: number }[], length: number, index: number) {
  const end = points.length - 1
  let t = 0
  return points.map(({ x, y }, i) => {
    const a = points[Math.max(0, i - 5)],
      b = points[Math.min(end, i + 5)]
    const before = Math.hypot(x - a.x, y - a.y),
      after = Math.hypot(b.x - x, b.y - y)
    const bend = 1 - Math.min(1, Math.hypot(b.x - a.x, b.y - a.y) / (before + after || 1))
    const down = (b.y - a.y) / (before + after || 1)
    const distance = (length * i) / end
    const ease = Math.min(1, Math.sqrt(Math.min(distance, length - distance) / 9))
    const rhythm = 1 + 0.13 * Math.sin(distance / 13 + index * 2)
    const velocity = (385 * rhythm * (0.25 + 0.75 * ease)) / (1 + 5 * Math.sqrt(bend))
    if (i) t += length < 3 ? 58 / end : (1000 * length) / (end * velocity)
    const p = length < 3 ? 0.57 : 0.13 + ease * (0.38 + 0.21 * down + 0.04 * Math.sin(distance / 6))
    return { x, y, p, t }
  })
}

// Resample the same gesture at a fixed input rate. A fast pass must have
// fewer points, not just more pointer events queued in a single frame.
export function sampleLine(paths: ReturnType<typeof geometry>, speed: number) {
  const events: Sample[] = []
  let offset = 0
  for (const { curve, pause } of paths) {
    const last = curve[curve.length - 1]
    events.push({ ...curve[0], type: 'down', t: offset })
    let i = 1
    for (let k = 1; ; k++) {
      const t = (k * 1000) / sampleRate
      const u = t * speed
      if (u >= last.t) break
      while (curve[i].t < u) i++
      const a = curve[i - 1],
        b = curve[i]
      const f = (u - a.t) / (b.t - a.t)
      events.push({
        type: 'move',
        t: offset + t,
        x: a.x + f * (b.x - a.x),
        y: a.y + f * (b.y - a.y),
        p: a.p + f * (b.p - a.p),
      })
    }
    offset += last.t / speed
    events.push({ ...last, t: offset, type: 'up', p: 0 })
    offset += pause / speed
  }
  return events
}

export function frameStats(gaps: number[]) {
  const sorted = [...gaps].sort((a, b) => a - b)
  const quantile = (q: number) => +sorted[Math.ceil(q * sorted.length) - 1].toFixed(1)
  return { frames: sorted.length, p95: quantile(0.95), max: quantile(1) }
}
