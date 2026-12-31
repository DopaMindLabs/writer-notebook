import { defineConfig } from 'vite'
export default defineConfig({
  build: {
    target: 'safari16',
    minify: false,
    lib: { entry: 'src/index.ts', formats: ['es'], fileName: () => 'index.js' },
  },
})
