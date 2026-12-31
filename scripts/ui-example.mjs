// Keep the standalone example out of the application's offline cache.
import { cpSync, copyFileSync, mkdirSync } from 'node:fs'

const from = 'packages/drawing-controls'
const to = 'dist/controls'
mkdirSync(to, { recursive: true })
copyFileSync(from + '/example.html', to + '/index.html')
cpSync(from + '/dist', to + '/dist', { recursive: true, filter: (path) => !path.endsWith('.ts') })
