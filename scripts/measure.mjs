import { build } from 'vite'
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { gzipSync } from 'node:zlib'

const sizes = {}
const root = resolve('.bench'),
  output = resolve('dist/benchmark')
mkdirSync(root, { recursive: true })
mkdirSync(output, { recursive: true })
for (const file of ['index.html', 'tiles.js'])
  copyFileSync('benchmark/scenes/' + file, root + '/' + file)
for (const name of ['canvas', 'ogl', 'konva', 'pixi', 'pixi-gl', 'pixi-app', 'pixi-vp']) {
  copyFileSync('benchmark/scenes/' + name + '.js', root + '/entry.js')
  const path = output + '/' + name
  await build({
    root,
    configFile: false,
    base: './',
    logLevel: 'error',
    build: { outDir: path, target: 'es2022', emptyOutDir: true },
  })
  let bytes = 0,
    zipped = 0
  const chunks = {}
  for (const file of readdirSync(path + '/assets').filter((f) => f.endsWith('.js'))) {
    const b = readFileSync(path + '/assets/' + file)
    chunks[file] = b.length
    bytes += b.length
    zipped += gzipSync(b, { level: 9 }).length
  }
  sizes[name] = { bytes, zipped, chunks }
  console.log(name, bytes, 'bytes,', zipped, 'gzip')
}
writeFileSync(output + '/sizes.json', JSON.stringify(sizes))
for (const file of ['index.html', 'run.js']) copyFileSync('benchmark/' + file, output + '/' + file)

// Share the editor input and drawing code, without shipping the test to the app.
await build({
  root: resolve('benchmark/handwriting'),
  configFile: false,
  base: './',
  logLevel: 'error',
  build: { outDir: output + '/handwriting', target: 'safari16', emptyOutDir: true },
})
