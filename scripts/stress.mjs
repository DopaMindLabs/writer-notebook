// Run the built editor in a temporary browser profile. Never open a user's database.
import { chromium, webkit } from '@playwright/test'
import { preview } from 'vite'

const server = await preview({
  build: { outDir: process.env.BENCH_DIST || 'dist' },
  preview: { host: '127.0.0.1', port: 4193, strictPort: true },
})
try {
  for (const engine of [webkit, chromium]) {
    const browser = await engine.launch({
      args:
        engine === chromium && process.env.SWIFTSHADER
          ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
          : [],
      executablePath: engine === webkit ? webkit.executablePath() : process.env.CHROMIUM_PATH,
    })
    try {
      const page = await browser.newPage({
        viewport: { width: 1024, height: 768 },
        deviceScaleFactor: 2,
        hasTouch: true,
        isMobile: true,
        serviceWorkers: 'block',
      })
      const errors = []
      page.on('pageerror', (err) => errors.push(err))
      await page.goto('http://127.0.0.1:4193/')
      await page.waitForSelector('body[data-ready]')
      const results = await page.evaluate(async () => {
        const canvas = document.querySelector('#board')
        const raf = window.requestAnimationFrame.bind(window)
        const frame = () => new Promise(raf)
        await frame()
        await frame()
        // Count synchronous input and editor frame work, excluding idle time.
        let work = 0
        window.requestAnimationFrame = (cb) =>
          raf((time) => {
            const start = performance.now()
            cb(time)
            work += performance.now() - start
          })
        const emit = (type, x, y, pressure) =>
          canvas.dispatchEvent(
            new PointerEvent('pointer' + type, {
              pointerId: 7,
              pointerType: 'pen',
              buttons: type === 'up' ? 0 : 1,
              clientX: x,
              clientY: y,
              pressure,
            }),
          )
        // Place 32 rows of 32 compact squiggles on the visible sheet.
        for (let i = 0; i < 1024; i++) {
          const x = 5 + (i % 32) * 32,
            y = 12 + Math.floor(i / 32) * 24
          emit('down', x, y, 0.25)
          for (let j = 1; j <= 16; j++) emit('move', x + j * 1.5, y + 7 * Math.sin(j * 0.7), 0.5)
          emit('up', x + 24, y + 7 * Math.sin(11.2), 0)
        }
        await frame()
        // Wait for the seed data to save before sampling.
        const db = await new Promise((resolve, reject) => {
          const req = indexedDB.open('writer-board-webgl')
          req.onsuccess = () => resolve(req.result)
          req.onerror = () => reject(req.error)
        })
        const count = () =>
          new Promise((resolve, reject) => {
            const req = db.transaction('objects').objectStore('objects').count()
            req.onsuccess = () => resolve(req.result)
            req.onerror = () => reject(req.error)
          })
        if ((await count()) !== 1024) throw Error('Seed failed')
        await frame()
        const lifts = [],
          longMoves = [],
          gaps = [],
          moveGaps = []
        const measure = async (samples, fn) => {
          work = 0
          const start = performance.now()
          fn()
          work += performance.now() - start
          const time = await frame()
          samples.push(work)
          return time
        }
        // Take the slower of the two frame intervals around each pen lift. This
        // includes delayed rasterisation whether the editor paints now or on RAF.
        for (let i = 0; i < 72; i++) {
          const x = 477 + (i % 7),
            y = 252 + (i % 9)
          emit('down', x, y, 0.25)
          for (let j = 1; j <= 32; j++)
            emit('move', x + 2 * j, y + 8 * Math.sin(j / 2), 0.45 + 0.2 * Math.cos(j / 3))
          const before = await frame()
          const during = await measure(lifts, () => emit('up', x + 64, y + 8 * Math.sin(16), 0))
          const after = await frame()
          gaps.push(Math.max(during - before, after - during))
        }
        // A single continuous line with four pen samples per frame.
        emit('down', 108, 590, 0.5)
        let last = await frame()
        for (let i = 0; i < 150; i++) {
          const time = await measure(longMoves, () => {
            for (let j = 1; j <= 4; j++) {
              const k = 4 * i + j
              emit('move', 108 + k * 1.3, 590 + 18 * Math.sin(k / 5), 0.5 + 0.2 * Math.cos(k / 6))
            }
          })
          moveGaps.push(time - last)
          last = time
        }
        emit('up', 888, 590 + 18 * Math.sin(120), 0)
        await frame()
        // Repeated crossings keep the same small area under the tip. This
        // catches work that grows with the length of a tightly looped stroke.
        const loopFrames = [],
          loopLifts = []
        for (let i = 0; i < 4; i++) {
          const x = 340 + 70 * i
          emit('down', x, 358, 0.45)
          let previous = await frame()
          for (let f = 0; f < 135; f++) {
            for (let j = 1; j <= 4; j++) {
              const k = 4 * f + j
              emit(
                'move',
                x + Math.sin(k / 7) * 24,
                358 + Math.sin((2 * k) / 7) * 19,
                0.46 + 0.15 * Math.sin(k / 6),
              )
            }
            const time = await frame()
            loopFrames.push(time - previous)
            previous = time
          }
          emit('up', x + Math.sin(540 / 7) * 24, 358 + Math.sin(1080 / 7) * 19, 0)
          const lifted = await frame()
          loopLifts.push(Math.max(lifted - previous, (await frame()) - lifted))
        }
        const stats = (arr) => {
          arr.sort((a, b) => a - b)
          const q = (f) => +arr[Math.ceil(arr.length * f) - 1].toFixed(2)
          return { n: arr.length, median: q(0.5), p95: q(0.95), max: q(1) }
        }
        return {
          saved: await count(),
          liftWorkMs: stats(lifts.slice(12)),
          liftFrameMs: stats(gaps.slice(12)),
          lateMoveWorkMs: stats(longMoves.slice(-60)),
          lateMoveFrameMs: stats(moveGaps.slice(-60)),
          loopFrameMs: stats(loopFrames),
          loopLiftFrameMs: stats(loopLifts),
        }
      })
      if (errors.length) throw errors[0]
      if (results.saved !== 1101) throw Error('Some strokes did not persist')
      console.log(engine.name(), browser.version(), results)
    } finally {
      await browser.close()
    }
  }
} finally {
  await server.close()
}
