import type { Nib } from './brushes.js'
import { clamp, cubic, STRIDE, type Point } from './geometry.js'

export type Wash = { dabs: Float64Array; phase: number }
export const DAB_SIZE = 6
export const FLATTEN = 0.44
// Match the oriented nib, so the eraser misses the empty corners of
// the bounding box even when a Pencil is held on its side.
export function washHit({ dabs }: Wash, point: Point, pad: number) {
  for (let k = 0; k < dabs.length; k += DAB_SIZE) {
    const x = point.x - dabs[k],
      y = point.y - dabs[k + 1],
      r = dabs[k + 2]
    if (x * x + y * y > (r + pad) ** 2) continue
    const tx = dabs[k + 4],
      ty = dabs[k + 5],
      lean = Math.hypot(tx, ty)
    if (lean < 0.001) return true
    const u = (x * tx + y * ty) / lean,
      v = (y * tx - x * ty) / lean
    if ((u / (r + pad)) ** 2 + (v / (r * (1 - FLATTEN * lean) + pad)) ** 2 <= 1) return true
  }
  return false
}

// Space imprints in brush radii, independent of event rate, frame cadence
// or later zoom. Pass the unused fraction on to the next sealed block.
export function layWash(
  curves: Float64Array,
  knots: Nib[],
  first: number,
  phase: number,
  final: boolean,
): Wash {
  const out: number[] = []
  const count = curves.length / STRIDE
  for (let i = 0; i < count; i++) {
    const k = i * STRIDE
    const a = knots[first + i],
      b = knots[first + i + 1] ?? a
    function dab(t: number, weight = 1) {
      out.push(
        cubic(curves, k, 2, t),
        cubic(curves, k + 1, 2, t),
        cubic(curves, k + 8, 1, t),
        (a.load + (b.load - a.load) * t) * weight,
        a.tx + (b.tx - a.tx) * t,
        a.ty + (b.ty - a.ty) * t,
      )
    }
    const length = (j: number) =>
      Math.hypot(curves[k + j] - curves[k + j + 2], curves[k + j + 1] - curves[k + j + 3])
    const extent = length(0) + length(2) + length(4)
    if (i === 0 && first === 0) dab(0, 2.1)
    if (!extent) {
      if (final && i === count - 1) dab(1, 2.1)
      continue
    }
    // Estimate arc length on short cubic intervals. Always evaluate the
    // actual cubic at the chosen parameter, even on a highly curved tip.
    const steps = clamp(Math.ceil(extent / Math.min(a.radius, b.radius)), 4, 64)
    let x = curves[k],
      y = curves[k + 1]
    for (let j = 1; j <= steps; j++) {
      const t = j / steps
      const xx = cubic(curves, k, 2, t),
        yy = cubic(curves, k + 1, 2, t)
      const radius = cubic(curves, k + 8, 1, (j - 0.5) / steps)
      const units = Math.min(128, Math.hypot(xx - x, yy - y) / (0.265 * radius))
      for (let offset = 1 - phase; offset <= units; offset++) dab((j - 1 + offset / units) / steps)
      phase = (phase + units) % 1
      x = xx
      y = yy
    }
    if (final && i === count - 1) dab(1, 1.6 + phase)
  }
  return { dabs: new Float64Array(out), phase }
}
