import type { Point } from '../../src/ink.ts'

// A parametric cubic smoothing spline. Measure distance in CSS pixels at
// capture, so uneven sample spacing and later pinches don't change the fit.
// Return [start, control, control, end, ...] in world coordinates for Konva.
export function smoothCurve(points: Point[], zoom: number) {
  const end = points.length - 1
  if (end < 1) return end < 0 ? [] : [points[0].x, points[0].y]
  const buffer = new Float64Array(7 * points.length)
  const column = (i: number) => buffer.subarray(i * points.length, (i + 1) * points.length)
  const step = column(0),
    weight = column(1),
    diagonal = column(2)
  const lower = column(3),
    outer = column(4),
    mx = column(5),
    my = column(6)
  for (let i = 0; i < end; i++) {
    const a = points[i],
      b = points[i + 1]
    step[i] = Math.max(0.15, Math.hypot(b.x - a.x, b.y - a.y) * zoom)
  }

  // Endpoints and sharp reversals split the fit into independent spans.
  // Single-pixel stair steps should not count as deliberate corners.
  for (let i = 1; i < end; i++) {
    const a = points[i - 1],
      b = points[i],
      c = points[i + 1]
    const before = step[i - 1],
      after = step[i]
    const shorter = Math.min(before, after)
    // A long gap alongside a tiny move can project its tangent far past
    // the samples. Break the spline there instead of inventing a loop.
    if (Math.max(before, after) > 4 * Math.max(3, shorter)) continue
    const dot = ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) * zoom * zoom
    const cosine = dot / (before * after)
    if (cosine < (shorter >= 2 ? 0.1 : -0.09)) continue
    // Estimate the turn over several pixels to avoid following digitisation noise.
    // Use a shorter smoothing length inside small loops, regardless of speed.
    let j = i - 1,
      k = i + 1,
      back = before,
      front = after
    while (j > 0 && back < 5) back += step[--j]
    while (k < end && front < 5) front += step[k++]
    const dx = (b.x - points[j].x) / back - (points[k].x - b.x) / front
    const dy = (b.y - points[j].y) / back - (points[k].y - b.y) / front
    const bend = (2 * zoom * Math.hypot(dx, dy)) / (back + front)
    const length = Math.min(4, Math.max(0.9, 0.27 / bend))
    weight[i] = length ** 4 / ((before + after) / 2)
  }

  // Reinsch's smoothing spline system for second derivatives. Each row
  // touches two neighbours per side. Factor once for both axes in O(n).
  for (let i = 1; i < end; i++) {
    if (!weight[i]) continue
    const left = 1 / step[i - 1],
      right = 1 / step[i],
      sum = left + right
    const main =
      (step[i - 1] + step[i]) / 3 +
      weight[i - 1] * left * left +
      weight[i] * sum * sum +
      weight[i + 1] * right * right
    if (i > 2 && weight[i - 2]) outer[i] = (weight[i - 1] * left) / step[i - 2] / diagonal[i - 2]
    if (weight[i - 1]) {
      const near =
        step[i - 1] / 6 - left * (weight[i - 1] * (left + 1 / step[i - 2]) + weight[i] * sum)
      lower[i] = (near - outer[i] * lower[i - 1]) / diagonal[i - 1]
    }
    diagonal[i] = Math.sqrt(main - lower[i] ** 2 - outer[i] ** 2)
    const a = points[i - 1],
      b = points[i],
      c = points[i + 1]
    mx[i] =
      ((c.x - b.x) * right -
        (b.x - a.x) * left -
        lower[i] * mx[i - 1] -
        outer[i] * (mx[i - 2] ?? 0)) /
      diagonal[i]
    my[i] =
      ((c.y - b.y) * right -
        (b.y - a.y) * left -
        lower[i] * my[i - 1] -
        outer[i] * (my[i - 2] ?? 0)) /
      diagonal[i]
  }
  for (let i = end - 1; i > 0; i--) {
    if (!weight[i]) continue
    const far = i + 2 < end ? outer[i + 2] : 0
    mx[i] = (mx[i] - lower[i + 1] * mx[i + 1] - far * (mx[i + 2] ?? 0)) / diagonal[i]
    my[i] = (my[i] - lower[i + 1] * my[i + 1] - far * (my[i + 2] ?? 0)) / diagonal[i]
  }
  function offset(m: Float64Array, i: number) {
    return weight[i] * ((m[i] - m[i - 1]) / step[i - 1] + (m[i] - m[i + 1]) / step[i])
  }
  let { x, y } = points[0]
  const out = [x, y]
  for (let i = 1; i <= end; i++) {
    const u = points[i].x + (i === end ? 0 : offset(mx, i))
    const v = points[i].y + (i === end ? 0 : offset(my, i))
    const h = step[i - 1] ** 2 / 18,
      dx = (u - x) / 3,
      dy = (v - y) / 3
    out.push(
      x + dx - h * (2 * mx[i - 1] + mx[i]),
      y + dy - h * (2 * my[i - 1] + my[i]),
      u - dx - h * (mx[i - 1] + 2 * mx[i]),
      v - dy - h * (my[i - 1] + 2 * my[i]),
      u,
      v,
    )
    x = u
    y = v
  }
  return out
}

// The spatial index and eraser use line segments. Subdivide only for hit
// testing, keeping the on-screen line as native cubic curves at every zoom.
export function hitSamples(curve: number[]) {
  if (!curve.length) return []
  const samples = [{ x: curve[0], y: curve[1], p: 0.5 }]
  for (let i = 0; i + 7 < curve.length; i += 6) {
    const x = curve[i],
      y = curve[i + 1],
      a = curve[i + 2],
      b = curve[i + 3]
    const c = curve[i + 4],
      d = curve[i + 5],
      u = curve[i + 6],
      v = curve[i + 7]
    // Bound the deviation from a chord by max |B''| / (8 * steps²).
    const second =
      6 *
      Math.max(Math.hypot(x - 2 * a + c, y - 2 * b + d), Math.hypot(a - 2 * c + u, b - 2 * d + v))
    const steps = Math.ceil(Math.sqrt(second / 2)) // 0.25 world units, 2 px at 800%
    for (let k = 1; k < steps; k++) {
      const t = k / steps,
        s = 1 - t
      samples.push({
        x: s ** 3 * x + 3 * s * s * t * a + 3 * s * t * t * c + t ** 3 * u,
        y: s ** 3 * y + 3 * s * s * t * b + 3 * s * t * t * d + t ** 3 * v,
        p: 0.5,
      })
    }
    samples.push({ x: u, y: v, p: 0.5 })
  }
  return samples
}
