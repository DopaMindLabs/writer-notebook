import { clamp, distance, type Sample } from './geometry.js'

export type BrushTip = 'brush' | 'monoline' | 'soft' | 'charcoal' | 'watercolour'
export type BrushDynamics = {
  /** Response strengths in [0,1]. Zero ignores the input. */
  pressureResponse: number
  speedResponse: number
  tiltResponse: number
  /** Pressure exponent, 0.1 to 5. */
  pressureCurve: number
}
export type WashSettings = {
  /** Material controls in [0,1]. */
  flow: number
  wetness: number
  granulation: number
  pooling: number
}
export type Brush = {
  colour: string
  width: number
  opacity: number
  tip?: BrushTip
  id?: string
} & Partial<BrushDynamics & WashSettings>
export type BrushDefinition = Readonly<Brush & { id: string; tip: BrushTip } & BrushDynamics>
export type BrushSpec = { id: string; tip: BrushTip } & Partial<Omit<Brush, 'id' | 'tip'>>

const defaults: Record<BrushTip, [number, number, number]> = {
  brush: [12, 1, 1],
  monoline: [4, 1, 0],
  soft: [48, 0.44, 0.75],
  charcoal: [16, 0.88, 0.75],
  watercolour: [48, 0.88, 0.86],
}
const material: WashSettings = { flow: 0.74, wetness: 0.68, granulation: 0.58, pooling: 0.62 }
function range(name: string, value: number, min = 0, max = 1) {
  if (!Number.isFinite(value) || value < min || value > max)
    throw new RangeError(name + ' must be between ' + min + ' and ' + max)
  return value
}
export function validateBrush(brush: Brush) {
  if (typeof brush.colour !== 'string' || !/^#[\da-fA-F]{6}$/.test(brush.colour))
    throw new TypeError('Expected a six-digit hex colour')
  if (!Number.isFinite(brush.width) || brush.width <= 0)
    throw new RangeError('Width must be positive')
  range('Opacity', brush.opacity)
}

/** A plain immutable value. The id is metadata and does not register global state. */
export function defineBrush(
  spec: BrushSpec & { tip: 'watercolour' },
): BrushDefinition & Readonly<WashSettings> & { readonly tip: 'watercolour' }
export function defineBrush(spec: BrushSpec): BrushDefinition
export function defineBrush(spec: BrushSpec): BrushDefinition {
  const { id, tip } = spec
  if (typeof id !== 'string' || !id.trim()) throw new TypeError('Provide a brush id')
  if (!Object.hasOwn(defaults, tip)) throw new RangeError('Unknown brush tip')
  const [width, opacity, pressure] = defaults[tip]
  const wash = tip === 'watercolour'
  const brush: BrushDefinition = {
    id,
    tip,
    colour: spec.colour ?? (wash ? '#216ca1' : '#232725'),
    width: spec.width ?? width,
    opacity: spec.opacity ?? opacity,
    pressureResponse: range('pressureResponse', spec.pressureResponse ?? pressure),
    pressureCurve: range('pressureCurve', spec.pressureCurve ?? 1, 0.1, 5),
    speedResponse: range('speedResponse', spec.speedResponse ?? (wash ? 0.74 : 0)),
    tiltResponse: range('tiltResponse', spec.tiltResponse ?? (wash ? 0.85 : 0)),
  }
  validateBrush(brush)
  const settings: Partial<WashSettings> = {}
  for (const key of Object.keys(material) as (keyof WashSettings)[]) {
    if (wash) settings[key] = range(key, spec[key] ?? material[key])
    else if (spec[key] !== undefined) throw new RangeError(key + ' requires the watercolour tip')
  }
  return Object.freeze({ ...brush, ...settings })
}
export const watercolour = defineBrush({ id: 'watercolour', tip: 'watercolour' })

// Measure in display pixels per millisecond and filter over distance.
// Repeated timestamps should keep the last valid speed.
export function speedAt(a: Sample | undefined, b: Sample, zoom: number, last?: number) {
  if (a?.time === undefined || b.time === undefined || b.time <= a.time) return last
  const d = distance(a, b) * zoom
  const speed = d / (d + 0.65 * (b.time - a.time))
  return last === undefined ? speed : last + (speed - last) * (1 - Math.exp(-d / 6))
}

// One nib per input knot. Tilt is a vector so interpolation across north
// does not make the brush spin.
export type Nib = { radius: number; load: number; tx: number; ty: number }
export function nib(brush: Brush, p: Sample, speed: number): Nib {
  const pressure =
    0.5 +
    (Math.pow(clamp(p.p, 0, 1), brush.pressureCurve ?? 1) - 0.5) * (brush.pressureResponse ?? 1)
  const velocity = speed * (brush.speedResponse ?? 0)
  const x = Math.tan((clamp(p.tiltX ?? 0, -89.9, 89.9) * Math.PI) / 180)
  const y = Math.tan((clamp(p.tiltY ?? 0, -89.9, 89.9) * Math.PI) / 180)
  const factor = (brush.tiltResponse ?? 0) / Math.hypot(x, y, 1)
  const tx = x * factor,
    ty = y * factor
  const wet = brush.tip === 'watercolour'
  const width = brush.width * (1 + Math.hypot(tx, ty) * 0.72)
  const response = brush.tip === 'brush' ? 0.91 : 0.68
  const radius =
    width * (0.5 + response * (pressure - 0.5)) * (wet ? 1 - 0.12 * velocity : 1 - 0.55 * velocity)
  const load = (0.17 + 0.83 * pressure) * (1 - 0.84 * velocity)
  return { radius, load, tx, ty }
}
