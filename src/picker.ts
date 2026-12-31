import { ColourBook, favourites, hex, hsv, normalise, pigmentNames } from './colour.ts'
import type { Brush } from '@dopamindlabs/drawing-engine'
import { el, btn, field, press, toast } from './ui.ts'
import { createIcons, X } from 'lucide'

const key = 'writer-board-palettes-v1'
function readBook() {
  try {
    return new ColourBook(localStorage.getItem(key))
  } catch {
    return new ColourBook()
  }
}

export function colourPicker(change: (brush: Brush) => void, finish: () => void) {
  const book = readBook()
  const collection = el('collection') as HTMLSelectElement
  const form = el('nameForm') as HTMLFormElement
  const wheel = el('wheel'),
    cursor = el('reticle'),
    input = field('hex')
  const brightness = field('brightness'),
    opacity = field('opacity'),
    slider = field('width')
  let brush: Brush,
    colour = hsv('#000000'),
    rename = false,
    manage = false
  let pointer: number | undefined,
    adjustedLight = false
  function persist() {
    try {
      localStorage.setItem(key, book.serialise())
    } catch {
      toast('Unable to save palettes on this device.')
    }
  }
  function render() {
    const value = brush.colour,
      angle = (colour.h * Math.PI) / 180
    if (document.activeElement !== input) input.value = value.toUpperCase()
    el('sample').style.backgroundColor = value
    cursor.style.backgroundColor = value
    cursor.style.left = 50 + 50 * colour.s * Math.cos(angle) + '%'
    cursor.style.top = 50 + 50 * colour.s * Math.sin(angle) + '%'

    wheel.setAttribute('aria-valuenow', String(Math.round(colour.h)))
    wheel.setAttribute(
      'aria-valuetext',
      Math.round(colour.h) + '° hue, ' + Math.round(colour.s * 100) + '% saturation',
    )
    brightness.style.setProperty('--tone', hex({ ...colour, v: 1 }))
    brightness.value = String(Math.round(colour.v * 100))
    opacity.style.setProperty('--tone', value)
    opacity.value = String(Math.round(brush.opacity * 100))
    el('light').textContent = brightness.value + '%'
    el('alpha').textContent = opacity.value + '%'
    slider.value = String(brush.width)
    if (document.activeElement !== field('size')) field('size').value = String(brush.width)
    const sample = el('preview').firstElementChild as HTMLElement
    sample.style.backgroundColor = value
    sample.style.height = Math.min(brush.width, 24) + 'px'
    sample.style.opacity = String(brush.opacity)
    for (const item of el('swatches').children)
      press(item as HTMLElement, (item as HTMLElement).dataset.colour === value)
  }
  function update() {
    brush.colour = hex(colour)
    render()
    change(brush)
  }
  function setValue(value: string) {
    colour = hsv(value)
    update()
  }
  function point(e: PointerEvent) {
    const r = wheel.getBoundingClientRect()
    const x = (2 * (e.clientX - r.left)) / r.width - 1,
      y = (2 * (e.clientY - r.top)) / r.height - 1
    colour.h = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
    colour.s = Math.min(1, Math.hypot(x, y))
    if (!adjustedLight && colour.v < 0.16) colour.v = 0.92
    update()
  }
  wheel.onpointerdown = (e) => {
    if (pointer !== undefined || e.button !== 0) return
    e.preventDefault()
    input.blur()
    pointer = e.pointerId
    if (e.isTrusted)
      try {
        wheel.setPointerCapture(pointer)
      } catch {
        pointer = undefined
      }
    point(e)
  }
  wheel.onpointermove = (e) => {
    if (pointer === e.pointerId) point(e)
  }
  wheel.onpointerup =
    wheel.onpointercancel =
    wheel.onlostpointercapture =
      (e) => {
        if (pointer === e.pointerId) pointer = undefined
      }
  wheel.onkeydown = (e) => {
    const step = e.shiftKey ? 10 : 1
    switch (e.key) {
      case 'ArrowLeft':
        colour.h = (colour.h + 360 - step) % 360
        break
      case 'ArrowRight':
        colour.h = (colour.h + step) % 360
        break
      case 'ArrowUp':
        colour.s = Math.min(1, colour.s + step / 100)
        break
      case 'ArrowDown':
        colour.s = Math.max(0, colour.s - step / 100)
        break
      default:
        return
    }
    e.preventDefault()
    e.stopPropagation()
    update()
  }
  input.onfocus = () => input.select()
  input.oninput = () => {
    const value = normalise(input.value)
    if (value && input.value.replace('#', '').length === 6) setValue(value)
  }
  input.onblur = () => {
    const value = normalise(input.value)
    if (value) setValue(value)
    input.value = brush.colour.toUpperCase()
  }
  input.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      input.blur()
    }
  }
  brightness.oninput = () => {
    adjustedLight = true
    colour.v = brightness.valueAsNumber / 100
    update()
  }
  opacity.oninput = () => {
    brush.opacity = opacity.valueAsNumber / 100
    update()
  }
  slider.oninput = () => {
    brush.width = slider.valueAsNumber
    update()
  }
  const size = field('size')
  const setSize = () => {
    if (Number.isFinite(size.valueAsNumber)) {
      slider.value = size.value
      brush.width = slider.valueAsNumber
      update()
    }
    size.value = String(brush.width)
  }
  size.onchange = setSize
  size.onblur = setSize
  size.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      size.blur()
    }
  }
  btn('doneColour').onclick = finish
  function hint(text: string) {
    el('paletteHint').textContent = text
    el('paletteHint').hidden = !text
  }
  function showBook(message = '') {
    collection.replaceChildren(...book.palettes.map((p, i) => new Option(p.name, String(i))))
    collection.selectedIndex = book.index
    el('managePalette').hidden = !manage
    btn('deletePalette').textContent = 'Delete palette'
    btn('deletePalette').hidden = btn('renamePalette').hidden = !book.custom
    btn('editPalette').hidden = !book.editable
    press(btn('editPalette'), manage)
    form.hidden = true
    const colours = book.current.colours
    const swatches = el('swatches')
    swatches.replaceChildren()
    colours.forEach((value, i) => {
      const b = document.createElement('button')
      b.dataset.colour = value
      const name = book.index === 0 ? pigmentNames[i] : value.toUpperCase()
      b.setAttribute('aria-label', (manage ? 'Remove ' : '') + name)
      b.title = b.getAttribute('aria-label')!
      const dot = document.createElement('span')
      dot.style.backgroundColor = value
      b.append(dot)
      if (manage) {
        const cross = document.createElement('i')
        cross.dataset.lucide = 'x'
        b.append(cross)
      }
      press(b, value === brush.colour)
      b.onclick = () => {
        if (manage) {
          book.remove(i)
          persist()
          showBook()
          return
        }
        setValue(value)
        finish()
      }
      swatches.append(b)
    })
    if (manage) createIcons({ icons: { X }, root: swatches })
    hint(
      message ||
        (manage && colours.length
          ? 'Tap a colour to remove it.'
          : colours.length
            ? ''
            : 'Choose a colour and tap Save.'),
    )
  }
  collection.onchange = () => {
    book.index = collection.selectedIndex
    manage = false
    showBook()
    persist()
  }
  btn('saveColour').onclick = () => {
    manage = false
    const added = book.save(brush.colour)
    showBook((added ? 'Saved to ' : 'Already in ') + book.current.name)
    persist()
  }
  const title = field('paletteTitle')
  function nameForm(edit: boolean) {
    rename = edit
    manage = false
    showBook()
    form.hidden = false
    title.value = edit ? book.current.name : ''
    title.setCustomValidity('')
    title.focus()
    title.select()
    form.scrollIntoView({ block: 'nearest' })
  }
  btn('newPalette').onclick = () => nameForm(false)
  btn('renamePalette').onclick = () => nameForm(true)
  btn('cancelName').onclick = () => showBook()
  title.oninput = () => title.setCustomValidity('')
  form.onsubmit = (e) => {
    e.preventDefault()
    const error = book.name(title.value, brush.colour, rename)
    if (error) {
      title.setCustomValidity(error)
      title.reportValidity()
      return
    }
    showBook(rename ? 'Palette renamed.' : 'First colour saved.')
    persist()
  }
  btn('editPalette').onclick = () => {
    manage = !manage
    showBook()
  }
  btn('stopEditing').onclick = () => {
    manage = false
    showBook()
  }
  btn('deletePalette').onclick = () => {
    if (book.index <= favourites) return
    const b = btn('deletePalette')
    if (b.textContent !== 'Delete permanently?') {
      b.textContent = 'Delete permanently?'
      return
    }
    book.delete()
    manage = false
    showBook()
    persist()
  }
  return (target: Brush, label: string, maximum: number, mode: 'brush' | 'eraser' | 'colour') => {
    adjustedLight = false
    brush = target
    colour = hsv(brush.colour)
    el('brush').textContent = label
    el('palette').dataset.mode = mode
    el('thickness').hidden = mode === 'colour'
    el('opacityRail').hidden = mode !== 'brush'
    slider.max = size.max = String(maximum)
    slider.min = size.min = mode === 'eraser' ? '4' : '0.5'
    manage = false
    showBook()
    render()
    el('palette').scrollTop = 0
  }
}
