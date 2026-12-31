# Writer Notebook

[Open the board](https://writer-notebook.vercel.app/latest) and write. The pen is active on launch. One infinite board holds handwriting, typed text, sticky notes, shapes, arrows and images.

## On iPad

- Open the board in Safari with WebGL 2 enabled. To use it from the Home Screen, choose **Share → Add to Home Screen** and open the icon once while online. Keep using the same launch method so you return to the same local storage.
- Write with Apple Pencil. The first stylus contact switches one finger to panning. To draw with your finger again, turn on **Draw with finger** in the notebook menu.
- Pinch with two fingers to zoom between 12.5% and 800%. The percentage button returns to 100%. The button to its right fits the board. The bottom-left button hides the controls.
- Tap an active nib or the colour circle to set the width and colour. Pen and pencil respond to pressure. A highlighter stroke keeps its opacity where it crosses itself. The eraser removes whole ink strokes.
- Add a sticky note, text, a shape or an image from the toolbar. Tap outside the editor to finish typing. Use the selection pointer to double-tap text and edit it again. You can also paste or drop an image.
- Drag an item or draw a selection rectangle around several items. Drag the corner to resize, or either end of an arrow to aim it. The selection menu lets you duplicate, bring to front or delete. A single coloured item also has a colour control.
- The notebook menu holds paper styles, the save status and **Export PNG**. It takes two taps to clear the board. Undo is available for the last 100 edits in this session.

On a keyboard, use P for pen, B for pencil, M for highlighter, W for watercolour, E for eraser, V for selection and H for hand. Hold Space to pan. Use ⌘/Ctrl + Z to undo and add Shift to redo.

## Drawing tools

Tap the paintbrush in the toolbar and choose **Watercolour**. Press harder for a broader, darker wash. Tilt the Pencil to turn the tip, move faster for a lighter stroke or paint over an area to deepen the colour. Pressure and tilt depend on stylus support.

Tap the colour circle to adjust **Pigment**, **Water**, **Grain** and **Edge pooling**. These change the amount of paint, the softness of the wash, the paper texture and the darkness of the rim. **Reset** restores those four controls and keeps your colour, opacity and width.

**Brush pen** varies with pressure, **Monoline** keeps its width, **Airbrush** softens the edges and **Charcoal** adds grain. The six geometry tools draw lines, arrows, rectangles, ellipses, triangles and diamonds. Drag to draw several in a row. The separate Shapes button places one at the centre for immediate editing.

- Choose outline, tint or solid before drawing. Turn on snapping or hold Shift for equal sides and 45° angles. Select an existing shape to cycle the fill or change its colour.
- Tap the colour circle for the wheel. Drag across the wheel for hue and saturation, then set brightness and opacity with the side sliders. You can also type a hex colour.
- Tap **Save** for Favourites, or **+** to create a named palette with the current colour. Choose a palette from the dropdown. Tap the edit icon to remove colours or rename or delete your own palettes.
- Set thickness with the slider or enter a precise value. Pen, pencil, monoline and shape strokes go up to 100 px. The highlighter, brush pen, charcoal and eraser reach 160 px. Airbrush and watercolour reach 240 px. Tap the active eraser again to change its size.

## Storage and updates

Each edit writes the changed objects to IndexedDB on this device. The board keeps its camera and tool preferences in local storage. Palettes stay in local storage on the same device. There is no account, cloud sync or live collaboration. Use one editing tab at a time. Clearing site data can remove your work.

Export draws the entire board from the stored objects, including content outside the current view. The PNG is a flattened copy limited to 4,096 pixels per side and 12 megapixels. Imported pictures are limited to 2,048 pixels per side. If local saving fails, export before closing the tab.

Production builds cache the app for offline launch. Online navigations request fresh HTML. Content hashes identify scripts and styles. Each Vercel deployment gets a new offline cache, checked against the HTML before activation. **Load update** in the notebook menu reloads when you choose. Updating does not require clearing site data.

## Independent packages

Notebook imports both packages through their public exports. They can be installed separately, and neither depends on the other.

- [@dopamindlabs/drawing-engine](packages/drawing-engine/README.md) handles WebGL rendering, pen input, spatial queries, the camera and history. Build its installable archive with `npm run pack:engine`.
- [@dopamindlabs/drawing-controls](packages/drawing-controls/README.md) provides the toolbar, colour wheel, palette manager and zoom controls. Each has an individual import. Build its installable archive with `npm run pack:controls`.

Notebook uses the public [custom brush API](packages/drawing-engine/README.md#custom-brushes) to define its watercolour preset. It chooses the tools and connects callbacks in [src/tools.ts](src/tools.ts) and [src/main.ts](src/main.ts). The app owns selection, text, images, menus and persistence. [Try the controls on an SVG](https://writer-notebook.vercel.app/controls/index.html) to switch skins and edit colours without loading the drawing engine or accessing your notebook.

## Drawing engine

The following paths are relative to `packages/drawing-engine/` unless stated otherwise.

1. `src/input.ts` routes touch, mouse and pen events. It trims repeated coalesced samples, handles interrupted contacts and keeps pinch navigation separate from writing.
2. `src/spline.ts` fits cubic curves at the original writing scale. `src/ink.ts` fits pressure separately and stores the curves with double-precision coordinates. Long strokes seal 64 spans at a time. Predicted points exist only in the live tip.
3. `src/board.ts` indexes all objects and applies reversible edits. The app’s `src/storage.ts` saves each edit in one transaction. Imported pictures use encoded bytes to avoid WebKit file-storage failures.
4. `src/gl/` converts visible curves to camera-relative GPU data. It chooses the subdivision count from curvature and display scale. Instanced shaders draw antialiased, variable-width segments into a coverage mask. Each highlighter stroke blends once.
5. `src/watercolour.ts` spaces imprints along the curve. `src/gl/wash.ts` accumulates water and pigment in separate channels. The paper texture stays in board coordinates during navigation and export.
6. The GPU keeps the board behind the active pen. Writing updates only the changed area. Panning and zooming reuse up to 32 tiles with a two-pixel border. The board model and decoded pictures still occupy memory as the document grows.

Canvas 2D handles text rasterisation, image resizing and PNG encoding. Ink, paper, shape rendering and board composition use WebGL 2. A lost graphics context can be rebuilt from the in-memory board.

## Development

Use Node 24 and npm. The web app needs no backend or API key.

```sh
npm ci --include=dev
npm run dev
```

Vercel builds from the repository root with `npm run build` and serves `dist`. Both `/` and `/latest` open the board. Earlier benchmark URLs redirect to the board.

The Tauri 2 shell uses the same frontend. With the native toolchain installed, run `npm run tauri dev` for desktop. On a Mac with Xcode and signing configured, use `npm run tauri ios init` followed by `npm run tauri ios dev` for a native development build. The web version runs independently.

## Verification

```sh
npm test
npm run build
npx playwright install --with-deps chromium webkit
npm run test:browser
npm run bench:ink
```

To repeat the 14 behaviour scenarios from `v0.1.0-alpha.1` on a new build, run `npm run test:browser -- tests/board.spec.ts tests/engine.spec.ts`. Both files and the Playwright configuration are unchanged in alpha.3. The full suite also checks the independent controls, custom brush API, wash rendering and persistence.

Browser tests read actual WebGL pixels before and after navigation and reload. They cover pressure, missing events, repeated samples, a 64× change in scale, highlighter overlap, object editing, PNG content, offline launch, save failures and graphics recovery.

The stress test uses temporary browser profiles. It draws 1,024 small strokes, 72 short strokes, a long wave and four continuous loops. It checks all 1,101 saved objects. It reports input and frame callback work separately from intervals between frames. Neither measure gives physical Pencil-to-screen latency. Check rapid dots, changing pressure, palm contact and fast loops on a real iPad.
