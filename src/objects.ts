import { Board, bounds, move, type Card, type Item } from '@dopamindlabs/drawing-engine'
import { connector, figure, isClosed, isFigureKind } from '@dopamindlabs/drawing-engine'
import {
  world,
  box,
  clamp,
  width,
  height,
  distance,
  overlaps,
  type Point,
} from '@dopamindlabs/drawing-engine'
import {
  camera,
  btn,
  el,
  field,
  choose,
  papers,
  pigments,
  closePanels,
  toast,
  prefs,
  editColour,
} from './tools.ts'
import { NOTE, TEXT, fontSize, typeface } from '@dopamindlabs/drawing-engine'
import type { Gesture } from '@dopamindlabs/drawing-engine'
import type { BBox } from '@dopamindlabs/drawing-engine'

export type Host = {
  board: Board
  images: WeakMap<ArrayBuffer, HTMLImageElement>
  edit: (before: Item[], after: Item[]) => void
  hide: (items: Item[]) => void
  float: (items: Item[]) => void
}
const focus = () => ({ x: innerWidth / 2, y: innerHeight / 2 })
const centre = (w: number, h: number, p = focus()) => {
  const c = world(camera, p)
  return box(c.x - w / 2, c.y - h / 2, w, h)
}
const screen = (b: BBox) =>
  box(
    (b.minX - camera.x) * camera.zoom,
    (b.minY - camera.y) * camera.zoom,
    width(b) * camera.zoom,
    height(b) * camera.zoom,
  )
const point = (e: PointerEvent) => ({ x: e.clientX, y: e.clientY })
const editor = el('editor') as HTMLTextAreaElement
const frame = el('selection'),
  actions = el('actions')
function position(target: HTMLElement, b: BBox) {
  Object.assign(target.style, {
    left: b.minX + 'px',
    top: b.minY + 'px',
    width: width(b) + 'px',
    height: height(b) + 'px',
  })
}
async function decode(blob: Blob) {
  const image = new Image(),
    url = URL.createObjectURL(blob)
  try {
    image.src = url
    await image.decode()
    return image
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function objects(host: Host) {
  const { board } = host
  let selected: Item[] = []
  let lastTap: { item: Item; time: number } | undefined
  let editing: { card: Card & BBox; original?: Item } | undefined
  function outline(b: BBox, range = false, items: Item[] = []) {
    const a = items.length === 1 && 'start' in items[0] ? items[0] : undefined
    frame.classList.toggle('arrow', !!a)
    for (const [id, p] of [
      ['handle', a?.end],
      ['tail', a?.start],
    ] as const) {
      const target = el(id)
      target.style.left = p ? (p.x - b.minX) * camera.zoom + 'px' : ''
      target.style.top = p ? (p.y - b.minY) * camera.zoom + 'px' : ''
    }
    frame.hidden = false
    frame.classList.toggle('range', range)
    actions.hidden = true
    position(frame, screen(b))
  }
  function show() {
    frame.hidden = actions.hidden = true
    if (!selected.length) return
    const b = bounds(selected),
      r = screen(b)
    if (!overlaps(r, box(0, 0, innerWidth, innerHeight))) return
    outline(b, false, selected)
    const one = selected.length === 1 ? selected[0] : undefined
    btn('edit').hidden = one?.kind !== 'text' && one?.kind !== 'note'
    btn('tint').hidden = !one || one.kind === 'image'
    btn('fill').hidden = !one || !isClosed(one.kind)
    actions.hidden = false
    const x = clamp(
      (r.minX + r.maxX - actions.offsetWidth) / 2,
      8,
      innerWidth - actions.offsetWidth - 8,
    )
    const min = el('dock').getBoundingClientRect().bottom + 10
    const y = r.minY - 58 > min ? r.minY - 58 : clamp(r.maxY + 12, min, innerHeight - 62)
    actions.style.left = x + 'px'
    actions.style.top = y + 'px'
  }
  function select(items: Item[]) {
    selected = items
    show()
  }
  function unselect() {
    select([])
  }
  function insert(item: Item) {
    host.edit([], [item])
    choose('select')
    select([item])
  }
  function sizeEditor() {
    const data = editing!
    const note = data.card.kind === 'note'
    const base = note ? NOTE : TEXT
    const w = width(data.card)
    const target = screen(data.card)
    const scale = clamp(
      width(target) / base,
      Math.min(0.83, (innerWidth - 24) / base),
      (innerWidth - 24) / base,
    )
    Object.assign(editor.style, {
      fontFamily: typeface,
      fontSize: fontSize(note) + 'px',
      padding: note ? '17px' : '4px',
      width: base + 'px',
      height: 'auto',
      transform: 'scale(' + scale + ')',
      background: note ? data.card.colour : '#fffefa',
      color: note ? '#282824' : data.card.colour,
    })
    const h = Math.max(note ? NOTE : 42, editor.scrollHeight + 2)
    // The iPad keyboard can cover the lower part of the layout viewport.
    const visible = window.visualViewport
    const top = visible?.offsetTop ?? 0
    const bottom = top + (visible?.height ?? innerHeight)
    const inset = bottom - top > 240 ? 76 : 10
    const maxH = Math.max(60, bottom - top - inset - 12) / scale
    editor.style.height = Math.min(maxH, h) + 'px'
    editor.style.overflowY = h > maxH ? 'auto' : 'hidden'
    editor.style.left = clamp(target.minX, 10, innerWidth - base * scale - 10) + 'px'
    editor.style.top =
      clamp(target.minY, top + inset, bottom - Math.min(maxH, h) * scale - 10) + 'px'
    data.card.maxY = data.card.minY + (w * h) / base
  }
  function finishEditor(cancel = false) {
    if (!editing) return
    const { card, original } = editing
    editing = undefined
    editor.hidden = true
    host.hide([])
    const text = editor.value.trimEnd()
    if (
      cancel ||
      (!text && card.kind === 'text') ||
      (original && 'text' in original && text === original.text)
    ) {
      if (original) select([original])
      return
    }
    const created = {
      ...card,
      ...(original ? { id: original.id, order: original.order } : board.id()),
      text,
    }
    host.edit(original ? [original] : [], [created])
    choose('select')
    select([created])
  }
  function write(note: boolean, original?: Item) {
    closePanels()
    unselect()
    const w = (note ? NOTE : TEXT) / camera.zoom,
      h = (note ? NOTE : 54) / camera.zoom
    const card: Card & BBox =
      original && 'text' in original
        ? { ...original }
        : {
            ...centre(w, h),
            kind: note ? 'note' : 'text',
            text: '',
            colour: note ? papers[0] : pigments[0],
          }
    if (original) host.hide([original])
    editing = { card, original }
    editor.value = card.text
    editor.hidden = false
    sizeEditor()
    editor.focus({ preventScroll: true })
    editor.setSelectionRange(editor.value.length, editor.value.length)
  }
  window.visualViewport?.addEventListener('resize', () => {
    if (editing) sizeEditor()
  })
  editor.oninput = sizeEditor
  editor.onblur = () => finishEditor()
  editor.onkeydown = (e) => {
    e.stopPropagation()
    if (e.key === 'Escape' || ((e.metaKey || e.ctrlKey) && e.key === 'Enter')) {
      e.preventDefault()
      finishEditor(e.key === 'Escape')
    }
  }
  btn('edit').onclick = () => write(selected[0].kind === 'note', selected[0])
  btn('text').onclick = () => write(false)
  btn('note').onclick = () => write(true)

  function selectGesture(e: PointerEvent): Gesture {
    const start = world(camera, point(e))
    const old = selected,
      b = bounds(old)
    const a = old.length === 1 && 'start' in old[0] ? old[0] : undefined
    const head = a && distance(a.end, start) * camera.zoom < 18
    const tail = a && distance(a.start, start) * camera.zoom < 18
    const resize =
      !a && old.length > 0 && distance({ x: b.maxX, y: b.maxY }, start) * camera.zoom < 18
    const hit = board.at(start, 6 / camera.zoom)[0]
    const inside =
      !a && old.length && overlaps(b, box(start.x, start.y, 0, 0)) && (!hit || old.includes(hit))
    if (!resize && !inside && !head && !tail) select(hit ? [hit] : [])
    const active = selected,
      area = bounds(active)
    const range = !active.length
    let changed = false,
      after = active
    return {
      sample(ev) {
        const p = world(camera, point(ev))
        if (!changed && distance(p, start) * camera.zoom < 3) return
        if (!changed && !range) host.hide(active)
        changed = true
        const dx = p.x - start.x,
          dy = p.y - start.y
        if (range) {
          const rect = box(
            Math.min(start.x, p.x),
            Math.min(start.y, p.y),
            Math.abs(dx),
            Math.abs(dy),
          )
          outline(rect, true)
          after = board.visible(rect)
        } else if (a && (head || tail)) {
          const target = head ? a.end : a.start
          const moved = { x: target.x + dx, y: target.y + dy }
          const from = head ? a.start : moved,
            to = head ? moved : a.end
          if (distance(from, to) * camera.zoom < 10) return
          const next = { ...a, ...connector(a.kind, from, to, a.brush) }
          after = [next]
          host.float(after)
          outline(next, false, after)
        } else {
          const scale = clamp(
            1 + (dx * width(area) + dy * height(area)) / (width(area) ** 2 + height(area) ** 2),
            0.05,
            100,
          )
          const stretch = active.length === 1 && isClosed(active[0].kind)
          const w = stretch ? Math.max(16 / camera.zoom, width(area) + dx) : width(area) * scale
          const h = stretch ? Math.max(16 / camera.zoom, height(area) + dy) : height(area) * scale
          const target = resize
            ? box(area.minX, area.minY, w, h)
            : box(area.minX + dx, area.minY + dy, width(area), height(area))
          after = active.map((item) => move(item, area, target))
          host.float(after)
          outline(target, false, after)
        }
      },
      end(cancel) {
        host.float([])
        if (changed && !range) host.hide([])
        if (cancel) {
          select(old)
          return
        }
        if (changed && !range) host.edit(active, after)
        select(after)
        if (!changed && hit && 'text' in hit) {
          if (lastTap?.item === hit && performance.now() - lastTap.time < 380) {
            write(hit.kind === 'note', hit)
            lastTap = undefined
          } else lastTap = { item: hit, time: performance.now() }
        }
      },
    }
  }
  btn('remove').onclick = () => {
    if (selected.length) {
      host.edit(selected, [])
      unselect()
    }
  }
  btn('tint').onclick = () => {
    const item = selected[0]
    if (!item || item.kind === 'image') return
    const current = 'brush' in item ? item.brush.colour : item.colour
    editColour(current, (colour) => {
      if (colour === current || selected[0] !== item) return
      const next =
        'brush' in item ? { ...item, brush: { ...item.brush, colour } } : { ...item, colour }
      host.edit([item], [next])
      select([next])
    })
  }
  btn('fill').onclick = () => {
    const item = selected[0]
    if (!item || 'brush' in item || 'text' in item || item.kind === 'image') return
    const fill = 'fill' in item ? item.fill : undefined
    const next: Item = {
      ...item,
      fill: fill === 'tint' ? 'solid' : fill === 'solid' ? 'none' : 'tint',
    }
    host.edit([item], [next])
    select([next])
  }
  btn('copy').onclick = () => {
    const b = bounds(selected),
      d = 20 / camera.zoom
    const clones = selected.map((item) => ({
      ...move(item, b, box(b.minX + d, b.minY + d, width(b), height(b))),
      ...board.id(),
    }))
    host.edit([], clones)
    select(clones)
  }
  btn('raise').onclick = () => {
    const after = selected.map((item) => ({ ...item, order: board.id().order }))
    host.edit(selected, after)
    select(after)
  }
  // The Insert menu creates a selected object instantly. The drawing
  // palette keeps its tool active for successive drags.
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-shape]')) {
    button.onclick = () => {
      const kind = button.dataset.shape!
      if (!isFigureKind(kind)) return
      const z = camera.zoom,
        p = world(camera, focus())
      const halfHeight = isClosed(kind) ? 62 / z : 0
      const made = figure(
        kind,
        { x: p.x - 90 / z, y: p.y - halfHeight },
        { x: p.x + 90 / z, y: p.y + halfHeight },
        { ...prefs.brushes[kind], width: prefs.brushes[kind].width / z },
        prefs.fill,
        false,
        z,
      )
      if (made) insert({ ...board.id(), ...made })
    }
  }
  async function image(file: File, p?: Point) {
    if (!file.type.startsWith('image/')) return
    try {
      let source = await decode(file),
        blob: Blob = file
      if (Math.max(source.width, source.height) > 2048 || file.type === 'image/svg+xml') {
        const scale = 2048 / Math.max(source.width, source.height)
        const temp = document.createElement('canvas')
        temp.width = Math.max(1, Math.round(source.width * scale))
        temp.height = Math.max(1, Math.round(source.height * scale))
        temp.getContext('2d')!.drawImage(source, 0, 0, temp.width, temp.height)
        blob = await new Promise<Blob>((ok, fail) =>
          temp.toBlob((data) => (data ? ok(data) : fail(Error('Decoding failed')))),
        )
        temp.width = temp.height = 0
        source = await decode(blob)
      }
      const ratio =
        Math.min(1, (innerWidth * 0.5) / source.width, (innerHeight * 0.5) / source.height) /
        camera.zoom
      // Some WebKit storage modes reject File and Blob records. Keep
      // the encoded bytes and MIME type, with decoded images in memory only.
      const bytes = await blob.arrayBuffer()
      host.images.set(bytes, source)
      insert({
        ...board.id(),
        ...centre(source.width * ratio, source.height * ratio, p),
        kind: 'image',
        bytes,
        mime: blob.type,
      })
    } catch {
      toast('Unable to import that image')
    }
  }
  btn('photo').onclick = () => {
    closePanels()
    field('upload').click()
  }
  field('upload').onchange = () => {
    const file = field('upload').files?.[0]
    if (file) void image(file)
    field('upload').value = ''
  }
  window.addEventListener('dragover', (e) => e.preventDefault())
  window.addEventListener('drop', (e) => {
    e.preventDefault()
    const file = e.dataTransfer?.files[0]
    if (file) void image(file, { x: e.clientX, y: e.clientY })
  })
  window.addEventListener('paste', (e) => {
    if (editing) return
    const file = e.clipboardData?.files[0]
    if (file) {
      e.preventDefault()
      void image(file)
    }
  })
  return {
    unselect,
    show,
    selectGesture,
    finishEditor,
    get editing() {
      return !!editing
    },
    get selected() {
      return selected.length > 0
    },
  }
}
