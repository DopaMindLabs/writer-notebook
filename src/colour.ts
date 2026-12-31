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

export const pigments = [
  '#232725',
  '#747774',
  '#2148ad',
  '#168eb5',
  '#177460',
  '#7c4fb4',
  '#c84239',
  '#e97130',
  '#eab332',
  '#ed5487',
  '#93d090',
  '#ffffff',
]
export const pigmentNames = [
  'Ink',
  'Graphite',
  'Blue',
  'Sky',
  'Green',
  'Purple',
  'Red',
  'Orange',
  'Gold',
  'Pink',
  'Mint',
  'White',
]
export type Collection = { name: string; colours: string[] }
export const builtins: Collection[] = [
  { name: 'Essentials', colours: pigments },
  {
    name: 'Earth',
    colours: [
      '#342a24',
      '#75513c',
      '#a45339',
      '#ca7850',
      '#cf9c64',
      '#e5c899',
      '#263d36',
      '#4c6250',
      '#879169',
      '#afad8b',
      '#d3cbbb',
      '#faf5ea',
    ],
  },
  {
    name: 'Pastels',
    colours: [
      '#fab7b4',
      '#ffc9a9',
      '#ffdf9a',
      '#fbefb6',
      '#c7e4b7',
      '#90cbbd',
      '#aed7ec',
      '#b5bdec',
      '#cdbce6',
      '#eabedc',
      '#efd4d7',
      '#f7f1ee',
    ],
  },
]
export const favourites = builtins.length
export class ColourBook {
  readonly palettes: Collection[] = [...builtins, { name: 'Favourites', colours: [] }]
  index = 0
  get current() {
    return this.palettes[this.index]
  }
  get editable() {
    return this.index >= favourites
  }
  get custom() {
    return this.index > favourites
  }
  constructor(saved?: string | null) {
    if (!saved) return
    try {
      const { palettes, index } = JSON.parse(saved)
      if (!Array.isArray(palettes)) return
      for (const [i, p] of palettes.entries()) {
        if (!Array.isArray(p?.colours)) continue
        const name = typeof p.name === 'string' ? p.name.trim().slice(0, 32) : ''
        if (!i) this.palettes[favourites].colours = this.valid(p.colours)
        else if (name && !this.has(name))
          this.palettes.push({ name, colours: this.valid(p.colours) })
      }
      if (Number.isInteger(index) && this.palettes[index]) this.index = index
    } catch {
      /* Ignore incomplete browser storage. */
    }
  }
  private valid(values: unknown[]) {
    return [
      ...new Set(
        values.filter((v): v is string => typeof v === 'string' && /^#[a-f0-9]{6}$/.test(v)),
      ),
    ]
  }
  private has(name: string, except = -1) {
    return this.palettes.some((p, i) => i !== except && p.name.toLowerCase() === name.toLowerCase())
  }
  serialise() {
    return JSON.stringify({ palettes: this.palettes.slice(favourites), index: this.index })
  }
  name(value: string, colour: string, rename: boolean) {
    const name = value.trim().slice(0, 32)
    if (!name) return 'Enter a palette name.'
    if (this.has(name, rename ? this.index : -1)) return 'That name is already in use.'
    if (rename && this.custom) this.current.name = name
    else this.index = this.palettes.push({ name, colours: [colour] }) - 1
  }
  save(colour: string) {
    if (!this.editable) this.index = favourites
    if (this.current.colours.includes(colour)) return false
    this.current.colours.push(colour)
    return true
  }
  remove(index: number) {
    if (this.editable) this.current.colours.splice(index, 1)
  }
  delete() {
    if (!this.custom) return
    this.palettes.splice(this.index, 1)
    this.index = favourites
  }
}
