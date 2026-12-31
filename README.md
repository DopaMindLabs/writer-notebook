# Writer Notebook

Open a single, infinite sheet and start writing. The pen is ready on launch. There is no account, notebook picker or introductory screen.

## Write

- Draw with a stylus, mouse or finger. The first stylus stroke switches the page to stylus-only mode for writing. To draw with a finger again, turn off **Stylus only** under **…**.
- Pinch to zoom and drag with two fingers to move. With stylus-only mode on, one finger moves the page. A mouse can pan with the hand tool or the space bar.
- Tap an active pen again, or the ink swatch, to set its colour and width. The highlighter has a constant width. The eraser removes whole strokes.
- Use the top button to collapse the tools. Choose **…** to change the paper, fit all writing, export a PNG or clear the sheet. Clearing needs a second tap and can be undone during that session.
- Keyboard shortcuts include P for pen, B for pencil, H for highlighter, E for eraser, and Cmd/Ctrl-Z and Cmd/Ctrl-Shift-Z for undo and redo.

On iPad, open the deployed URL in Safari, use **Share → Add to Home Screen**, then open the icon once while online. The web build caches the writing screen for subsequent offline launches. Use the same icon and URL each time.

Open **…** to see the build number and reload the app. When a new release is ready, **Reload** changes to **Load update**. The app waits for you to choose when to reload, so it never interrupts writing. Reloading starts a new undo history.

### Compare ink on iPad

Open the [practice sheet](https://writer-notebook.vercel.app/benchmark/konva-ink/), tap **12.5%**, write a loop and pinch to enlarge it. Switch between views to compare the same stroke at the same zoom. The **100%** and **800%** presets centre on the nearest visible recorded point.

- **Smooth** starts selected. Konva draws cubic curves fitted to the pen positions at the original writing scale. The fit follows tight bends more closely and keeps the first and last points fixed. A prediction can extend the live tip but never changes the fitted stroke.
- **Konva** shows the original line through the measured points with tension 0.35 and round joins.
- **Canvas 2D** shows the notebook's quadratic outlines and tiled renderer.

All three views share a fixed 2.25-unit pen, undo, redo, eraser and clear. The sheet keeps the original samples in memory until you reload or leave. It never opens the notebook database. The regular notebook keeps its pressure response and smoothing.

### Check missed Pencil strokes

Open [Try Pencil](https://writer-notebook.vercel.app/benchmark/handwriting/#pencil) and write “logic” on the ruled area. Lift after each letter and dot the “i” separately. Expect six pen downs, six pen ups and six strokes. If a letter goes missing, compare these counts. The test keeps your handwriting in memory and never opens your notebook.

Select **Replay** to watch simulated handwriting at half, normal and double speed. Switch between Pen and Pencil or choose the longer sample.

### Where your notes live

Strokes are stored in IndexedDB on this device. The paper, tool preferences and last view are local too. There is no remote copy or synchronisation. Browser tabs, Home Screen installs, native apps and different deployment URLs can have separate storage. Use a single editing window. Clearing site data or uninstalling can remove your notes. Export important work before changing devices. PNG exports are flattened images, limited to 4,096 pixels on the longest side.

## Develop

Use Node 24 and npm.

```sh
npm ci
npm run dev
```

Vite serves the editor at `http://localhost:1420`. It uses TypeScript, Canvas 2D and an RBush index. Each stroke has one identity, even when it crosses multiple 512-pixel tiles. The renderer keeps up to 48 raster tiles.

The renderer draws both edges of a stroke as quadratic Bézier curves. At tight bends it splits the curve and interpolates pressure along each section. Live ink, tiles and PNG export use the same outline. Existing notes use the new curves when reopened, with no change to the stored points.

The transparent layer draws new samples during each pen event. It reuses finished sections and repaints just the area near the tip. The last three interior samples receive light position and pressure smoothing. Where available, the browser's first predicted pen sample can extend the preview by up to 6 screen pixels. Predictions never enter the saved stroke.

The opaque pen paints finished sections directly onto the paper in batches of 24 samples. Large screens use a moving 512 × 512 pixel canvas for the tip. Wider movements fall back to the full overlay. Translucent ink and finger input stay on the overlay until release so overlapping highlighter strokes retain their opacity and a pinch can cancel a finger mark. Cached tiles apply new ink when next displayed. Erasing and undo invalidate affected tiles to restore the stacking order.

The working set currently includes the full stroke model in memory. Tiling bounds the raster cache, not the size of the document. The undo history holds the last 100 operations in this session.

### Web and Vercel

```sh
npm run build:web
npm run preview
```

Vercel uses the repository root, `npm ci --include=dev`, `npm run build:web` and the `dist` directory. No API keys, remote database or native toolchain are required. The writing page is at `/` and the independent renderer comparison is at `/benchmark/`. The benchmark dependencies are excluded from the notebook page and its offline cache.

Online navigations fetch fresh HTML. Vercel serves the page and service worker with `no-store`, while Vite gives changed JavaScript and CSS new filenames. The build hashes the deployment identifier and app files into a separate offline cache name. A new worker replaces the previous cache only after the new files download successfully. The `/latest` alias bypasses the old cache-first worker for the first upgrade on the same origin. Site data includes locally stored notes, so avoid clearing it to update the app.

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
