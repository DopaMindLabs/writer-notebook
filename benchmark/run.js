const names = {
  canvas: 'Canvas 2D',
  ogl: 'OGL',
  konva: 'Konva Core',
  pixi: 'PixiJS lean',
  'pixi-gl': 'PixiJS WebGL',
  'pixi-app': 'PixiJS App',
  'pixi-vp': 'PixiJS + viewport',
}
const status = document.getElementById('status')
const start = document.getElementById('start')
const view = document.getElementById('view')
const rows = {}
const kb = (v) => (v / 1000).toFixed(1)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let sizes
try {
  sizes = await fetch('./sizes.json').then((r) => r.json())
  for (const [key, { bytes, zipped }] of Object.entries(sizes)) {
    const row = (rows[key] = document.getElementById('results').insertRow())
    for (const text of [names[key], kb(bytes), kb(zipped), '–', '–', '–'])
      row.insertCell().textContent = text
  }
  status.textContent = 'Ready to test'
  start.disabled = false
} catch {
  status.textContent = 'Reconnect to load the benchmark.'
}

let cancelled = false
document.addEventListener('visibilitychange', () => {
  if (document.hidden) cancelled = true
})
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))

async function run(key) {
  const child = document.createElement('iframe')
  child.title = names[key]
  child.src = './' + key + '/'
  view.replaceChildren(child)
  for (let i = 0; i < 100 && !child.contentWindow?.redraw && !cancelled; i++) await sleep(50)
  if (cancelled) return
  const win = child.contentWindow
  if (!win?.redraw) throw new Error('Renderer unavailable')
  const loaded = new Set(
    win.performance.getEntriesByType('resource').map((e) => e.name.split('/').pop()),
  )
  const cells = rows[key].cells
  const bytes = [...loaded].reduce((n, f) => n + (sizes[key].chunks[f] ?? 0), 0)
  cells[3].textContent = bytes ? kb(bytes) : '–'
  const times = []
  let last
  for (let i = 0; i <= 140; i++) {
    const t = await frame()
    if (cancelled) return
    if (i > 20) times.push(t - last)
    last = t
    const a = (2 * Math.PI * (i - 20)) / 120
    const z = 1.5 + 0.38 * Math.cos(a)
    win.redraw(-(z - 1) * (512 + 360 * Math.sin(a)), -(z - 1) * (512 + 360 * Math.cos(a)), z)
  }
  times.sort((a, b) => a - b)
  cells[4].textContent = ((times[59] + times[60]) / 2).toFixed(1)
  cells[5].textContent = times[113].toFixed(1)
}
start.onclick = async () => {
  cancelled = false
  start.disabled = true
  let i = 0,
    failures = 0
  for (const row of Object.values(rows))
    for (const cell of [...row.cells].slice(3)) cell.textContent = '–'
  for (const key of Object.keys(sizes)) {
    const row = rows[key]
    status.textContent = `${++i} of ${Object.keys(sizes).length} · ${names[key]}`
    row.className = 'active'
    try {
      await run(key)
    } catch {
      failures++
      row.cells[4].textContent = 'N/A'
    }
    view.replaceChildren()
    row.className = ''
    if (cancelled) break
  }
  status.textContent = cancelled
    ? 'Paused when the tab was hidden. Run again.'
    : failures
      ? 'Finished with unsupported renderers'
      : 'Test complete'
  start.textContent = 'Run again'
  start.disabled = false
}
