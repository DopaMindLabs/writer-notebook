# @dopamindlabs/drawing-engine

An interactive WebGL 2 canvas for handwriting, sketching and vector shapes. The ES module includes the spatial index and TypeScript declarations. It needs no UI framework, external styles, application server or run-time npm dependencies. Your app owns the toolbar and storage.

## Try it

With Node 24, run `npm ci --include=dev` and `npm run pack:engine` at the repository root. Install the resulting local archive in a separate app.

```sh
npm install ./dopamindlabs-drawing-engine-0.1.0-alpha.2.tgz
```

For a standalone example, serve the installed directory over HTTP with `python3 -m http.server 8080 --bind 127.0.0.1 --directory node_modules/@dopamindlabs/drawing-engine` and open [example.html](http://127.0.0.1:8080/example.html). The same page runs from this workspace after building the package.

## Embed

Give the canvas a CSS size independent of its pixel buffer. Put padding on a surrounding element. The engine tracks resizing and pointer coordinates relative to the canvas.

```html
<canvas id="pad" style="display:block;width:100%;height:65vh"></canvas>
```

```ts
import { createDrawing } from '@dopamindlabs/drawing-engine'

const pad = createDrawing(document.querySelector<HTMLCanvasElement>('#pad')!, {
  paper: 'dots',
  tool: { tool: 'pen', width: 2, colour: '#254239', pressure: true },
  onChange(edit) { console.log('Edit', edit) },
})
pad.addFigure('ellipse', { x: 80, y: 40 }, { x: 220, y: 120 }, {
  colour: '#0e7864', fill: 'tint',
})
pad.setTool('marker', { colour: '#ffd749', width: 36, opacity: 0.4 })
```

## API

- `setTool(name, settings)` selects a tool for subsequent contact. Use `pen`, `pencil`, `marker` (highlighter), `brush`, `monoline`, `soft` (airbrush), `charcoal`, `eraser` (whole strokes), `hand` or any figure. Colours use six-digit hex with a leading #. Width is positive in board units. Opacity runs from 0 to 1.
- `setColour(hex)`, `setThickness(width)` and `setOpacity(value)` update the active tool while preserving its other settings. Use `setBrush({ colour, width, opacity, pressure })` to update several settings together. Read `tool` for a copy of the active options and `brush` for the resolved brush including defaults.
- `on('toolChanged', listener)` sends a copy of the updated options on each tool or brush change. `subscribe(listener)` receives the event name `tool`, `edit` or `dispose`. Both return an unsubscribe function.
- `addStroke(samples, { tool: 'pen' })` accepts world coordinates and normalised pressure as `{ x, y, p }`. `addFigure(kind, from, to, settings)` accepts `line`, `arrow`, `box`, `ellipse`, `triangle` or `diamond`. Set `fill` to `none`, `tint` or `solid`. Set `snap` for equal sides or 45° angles.
- `hitTest(point, radius)` searches the board in world coordinates. Use `world(pad.camera, point)` to convert a canvas-local CSS point. `zoomTo(scale, anchor)` takes an optional canvas-local anchor. Use a zoom between 0.125 and 8. `setPaper` accepts `blank`, `dots`, `lines` or `grid`.
- `undo()`, `redo()`, `clear()` and `edit(before, after)` take part in the same history. Treat board objects as immutable. `onChange` receives committed edits. Use `onViewEnd` for camera changes.
- `finish()` commits the current gesture. `snapshot()` returns a copy of the committed items, camera and paper. It contains typed arrays and may include image bytes. Store it in IndexedDB or another format that preserves binary data. Restore it with `createDrawing(canvas, snapshot)`. Tool selection and undo history belong to the session.
- `await pad.exportPNG()` returns a flattened PNG Blob of the board and rejects for an empty board. Call `pad.dispose()` on unmount to remove event listeners, disconnect observers and release rendering resources.

The alpha API and snapshot schema may change. The engine does not read or write browser storage. Consumers can use `onStart` to decline a contact, choose a tool or supply a custom gesture.
