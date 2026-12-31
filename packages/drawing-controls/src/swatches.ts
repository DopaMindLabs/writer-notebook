import { pigmentNames } from './book.js'
import type { PaletteModel } from './palettes.js'
import { lookup, press, type Icons } from './dom.js'
import markup from './palettes.html?raw'
export function bindPalettes(
  root: HTMLElement,
  book: PaletteModel,
  value: () => string,
  pick: (colour: string) => void,
  icons: Icons,
  useNames: boolean,
) {
  root.innerHTML = markup
  const { el, btn, field } = lookup(root)
  let manage = false,
    rename = false
  const collection = el('collection') as HTMLSelectElement
  const form = el('nameForm') as HTMLFormElement
  function highlight() {
    for (const item of el('swatches').children)
      press(item, (item as HTMLElement).dataset.colour === value())
  }
  function hint(text: string) {
    el('paletteHint').textContent = text
    el('paletteHint').hidden = !text
  }
  function showBook(message = '') {
    collection.replaceChildren(
      ...book.palettes.map((p, i) =>
        Object.assign(root.ownerDocument.createElement('option'), {
          textContent: p.name,
          value: String(i),
        }),
      ),
    )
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
    colours.forEach((colour, i) => {
      const b = root.ownerDocument.createElement('button')
      b.type = 'button'
      b.setAttribute('part', 'swatch')
      b.dataset.colour = colour
      const name = useNames && book.index === 0 ? pigmentNames[i] : colour.toUpperCase()
      b.setAttribute('aria-label', (manage ? 'Remove ' : '') + name)
      b.title = b.getAttribute('aria-label')!
      const dot = root.ownerDocument.createElement('span')
      dot.setAttribute('part', 'swatch-dot')
      dot.style.backgroundColor = colour
      b.append(dot)
      if (manage) {
        b.append(icons.icon('x'))
      }
      press(b, colour === value())
      b.onclick = () => {
        if (manage) {
          book.remove(i)
          return
        }
        pick(colour)
      }
      swatches.append(b)
    })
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
    manage = false
    book.select(collection.selectedIndex)
  }
  btn('saveColour').onclick = () => {
    manage = false
    const added = book.save(value())
    showBook((added ? 'Saved to ' : 'Already in ') + book.current.name)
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
    try {
      if (rename) book.rename(title.value)
      else book.create(title.value, value())
    } catch (error) {
      title.setCustomValidity((error as Error).message)
      title.reportValidity()
      return
    }
    showBook(rename ? 'Palette renamed.' : 'First colour saved.')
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
    if (!book.custom) return
    const b = btn('deletePalette')
    if (b.textContent !== 'Delete permanently?') {
      b.textContent = 'Delete permanently?'
      return
    }
    manage = false
    book.delete()
  }

  const reset = () => {
    manage = false
    showBook()
  }
  reset()
  return {
    highlight,
    reset,
    refresh() {
      if (!book.editable) manage = false
      showBook()
    },
  }
}
