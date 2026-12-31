import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

// Only the notebook belongs in the offline cache. Benchmarks load on request.
const files = readdirSync('dist', { recursive: true, withFileTypes: true })
  .filter((file) => file.isFile())
  .map((file) => (file.parentPath + '/' + file.name).replaceAll('\\', '/').slice(4))
  .sort()
const worker = readFileSync('scripts/worker.js', 'utf8')
const hash = createHash('sha256').update(worker)
// A redeploy of the same commit also gets a fresh offline cache on Vercel.
hash.update(process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_URL || '')
for (const name of files) hash.update(name).update(readFileSync('dist' + name))
const version = hash.digest('hex').slice(0, 16)
const html = readFileSync('dist/index.html', 'utf8').replace('__NOTEBOOK_BUILD__', version)
writeFileSync('dist/index.html', html)
writeFileSync(
  'dist/sw.js',
  `const VERSION='notebook-${version}', FILES=${JSON.stringify(files)};\n${worker}`,
)
