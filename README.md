# Writer Notebook

Open a single, infinite sheet and start writing. The pen is ready on launch. There is no account, notebook picker or introductory screen.

## Write

- Draw with a stylus, mouse or finger. The first stylus stroke switches the page to stylus-only mode for writing. To draw with a finger again, turn off **Stylus only** under **…**.
- Pinch to zoom and drag with two fingers to move. With stylus-only mode on, one finger moves the page. A mouse can pan with the hand tool or the space bar.
- Tap an active pen again, or the ink swatch, to set its colour and width. The highlighter has a constant width. The eraser removes whole strokes.
- Use the top button to collapse the tools. Choose **…** to change the paper, fit all writing, export a PNG or clear the sheet. Clearing needs a second tap and can be undone during that session.
- Keyboard shortcuts include P for pen, B for pencil, H for highlighter, E for eraser, and Cmd/Ctrl-Z and Cmd/Ctrl-Shift-Z for undo and redo.

On iPad, open the deployed URL in Safari, use **Share → Add to Home Screen**, then open the icon once while online. The web build caches the writing screen for subsequent offline launches. Use the same icon and URL each time.

### Where your notes live

Strokes are stored in IndexedDB on this device. The paper, tool preferences and last view are local too. There is no remote copy or synchronisation. Browser tabs, Home Screen installs, native apps and different deployment URLs can have separate storage. Use a single editing window. Clearing site data or uninstalling can remove your notes. Export important work before changing devices. PNG exports are flattened images, limited to 4,096 pixels on the longest side.

## Develop

Use Node 24 and npm.

```sh
npm ci
npm run dev
```

Vite serves the editor at `http://localhost:1420`. It uses TypeScript, two Canvas 2D layers and an RBush index. Each stroke has one identity, even when it crosses multiple 512-pixel tiles. The renderer keeps up to 48 raster tiles.

The transparent layer draws new samples during each pen event. It reuses finished sections and repaints just the area near the tip. The last three interior samples receive light position and pressure smoothing. Where available, the browser's first predicted pen sample can extend the preview by up to 6 screen pixels. Predictions never enter the saved stroke.

Lifting the pen adds the real stroke directly to the paper. Cached tiles apply new ink when next displayed. Erasing and undo invalidate affected tiles so the renderer can restore the original stacking order.

The working set currently includes the full stroke model in memory. Tiling bounds the raster cache, not the size of the document. The undo history holds the last 100 operations in this session.

### Web and Vercel

```sh
npm run build:web
npm run preview
```

Vercel uses the repository root, `npm ci --include=dev`, `npm run build:web` and the `dist` directory. No API keys, remote database or native toolchain are required. The writing page is at `/` and the independent renderer comparison is at `/benchmark/`. The benchmark dependencies are excluded from the notebook page and its offline cache.

### Tauri 2

The shell loads the same Vite frontend from `dist`. The native build omits the benchmark. Follow the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for the target platform. For local desktop development run `npm run tauri dev`.

To create the iOS project on a Mac with Xcode, configure your signing team and run the following commands. Use a unique identifier if the development team does not own the configured one.

```sh
npm run tauri ios init
npm run tauri ios dev
```

The iOS build requires signing. A macOS DMG cannot run on an iPad. An installed website is enough to test the writing surface in Safari.

## Verify

```sh
npm test
npm run build:web
npx playwright install --with-deps chromium webkit
npm run test:browser
npm run bench:ink
npm run bench:index
```

[Benchmark method and initial results](benchmark/README.md) include all seven builds. Browser tests cover pen events, pressure samples, touch navigation, erasing across tiles, undo, local persistence, export and offline relaunch. Check real pen latency, force and palm rejection on hardware.
