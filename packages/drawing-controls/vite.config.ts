import { defineConfig } from 'vite'
export default defineConfig({
  build: {
    target: 'safari16',
    minify: false,
    lib: {
      entry: ['index', 'toolbar', 'colour-wheel', 'palettes', 'zoom'].map(
        (name) => 'src/' + name + '.ts',
      ),
      formats: ['es'],
      fileName: (_format, name) => name + '.js',
    },
  },
})
