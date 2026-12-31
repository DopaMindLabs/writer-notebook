export type HSV = { h: number; s: number; v: number }
export function normalise(value: string) {
  const digits = value.trim().replace(/^#/, '').toLowerCase()
  if (/^[a-f0-9]{6}$/.test(digits)) return '#' + digits
  if (/^[a-f0-9]{3}$/.test(digits)) return '#' + [...digits].map((v) => v + v).join('')
}
export function hsv(hex: string): HSV {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const v = Math.max(r, g, b),
    delta = v - Math.min(r, g, b)
  const sector = !delta
    ? 0
    : v === r
      ? (g - b) / delta
      : v === g
        ? (b - r) / delta + 2
        : (r - g) / delta + 4
  return { h: (sector * 60 + 360) % 360, s: v ? delta / v : 0, v }
}
export function hex({ h, s, v }: HSV) {
  const channel = (offset: number) => {
    const k = (offset + h / 60) % 6
    const c = v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)))
    return Math.round(c * 255)
      .toString(16)
      .padStart(2, '0')
  }
  return '#' + channel(5) + channel(3) + channel(1)
}
