export type Point = { x: number; y: number }

/** Optional monotonic time in ms and PointerEvent tilt angles in degrees. */
export type Sample = Point & { p: number; time?: number; tiltX?: number; tiltY?: number }

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
export const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y)

// Each segment is a cubic centreline and a cubic radius. The shader works
// in local pixel coordinates, while the document retains double precision.
export const STRIDE = 12

export function cubic(d: Float64Array, k: number, step: number, t: number) {
  const s = 1 - t
  return (
    s * s * s * d[k] +
    3 * s * s * t * d[k + step] +
    3 * s * t * t * d[k + 2 * step] +
    t * t * t * d[k + 3 * step]
  )
}
