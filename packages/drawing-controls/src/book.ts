import { normalise } from './colour.js'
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
  readonly palettes: Collection[]
  readonly favourites: number
  index = 0
  get current() {
    return this.palettes[this.index]
  }
  get editable() {
    return this.index >= this.favourites
  }
  get custom() {
    return this.index > this.favourites
  }
  constructor(saved?: string | null, presets: readonly Collection[] = builtins) {
    this.palettes = []
    for (const preset of presets) {
      const name = preset.name.trim().slice(0, 32)
      if (!name || name.toLowerCase() === 'favourites' || this.has(name))
        throw new Error('Invalid or duplicate preset name')
      const colours = preset.colours.map((c) => {
        const value = normalise(c)
        if (!value) throw new TypeError('Expected a hex colour')
        return value
      })
      this.palettes.push({ name, colours: [...new Set(colours)] })
    }
    this.favourites = this.palettes.length
    this.palettes.push({ name: 'Favourites', colours: [] })
    if (!saved) return
    try {
      const { palettes, index } = JSON.parse(saved)
      if (!Array.isArray(palettes)) return
      for (const [i, p] of palettes.entries()) {
        if (!Array.isArray(p?.colours)) continue
        const name = typeof p.name === 'string' ? p.name.trim().slice(0, 32) : ''
        if (!i) this.palettes[this.favourites].colours = this.valid(p.colours)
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
    return JSON.stringify({ palettes: this.palettes.slice(this.favourites), index: this.index })
  }
  name(value: string, colour: string, rename: boolean) {
    const name = value.trim().slice(0, 32)
    if (!name) return 'Enter a palette name.'
    if (this.has(name, rename ? this.index : -1)) return 'That name is already in use.'
    if (rename && this.custom) this.current.name = name
    else this.index = this.palettes.push({ name, colours: [colour] }) - 1
  }
  save(colour: string) {
    if (!this.editable) this.index = this.favourites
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
    this.index = this.favourites
  }
}
