# @dopamindlabs/drawing-engine

An interactive WebGL 2 canvas for handwriting, sketching and vector shapes. The ES module includes the spatial index and TypeScript declarations. It needs no UI framework, external styles, application server or run-time npm dependencies. Your app owns the toolbar and storage.

## Try it

With Node 24, run `npm ci --include=dev` and `npm run pack:engine` at the repository root. Install the resulting local archive in a separate app.

```sh
npm install ./dopamindlabs-drawing-engine-0.1.0-alpha.3.tgz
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

## Custom brushes

`defineBrush` creates a validated, frozen value. Pick a tip, give the brush an ID and override any defaults. The app can store these definitions as JSON and decide which ones to show. The engine has no global brush registry. Two pads can use the same ID with different settings.

```ts
import { createDrawing, defineBrush, watercolour } from '@dopamindlabs/drawing-engine'

const indigo = defineBrush({
  ...watercolour,
  id: 'indigo',
  colour: '#3c378d',
  width: 72,
  flow: 0.62,
  wetness: 0.92,
  pooling: 0.32,
  pressureCurve: 1.3,
})
const pad = createDrawing(document.querySelector<HTMLCanvasElement>('#pad')!, { tool: indigo })

// Each stroke keeps its own settings.
pad.addStroke([
  { x: 65, y: 80, p: 0.3, time: 0, tiltX: 35 },
  { x: 160, y: 110, p: 0.8, time: 300, tiltX: 28 },
  { x: 260, y: 80, p: 0.5, time: 405, tiltX: 10 },
], indigo)

const liner = defineBrush({
  id: 'fine-liner', tip: 'monoline', width: 2, colour: '#232725', speedResponse: 0.2,
})
pad.setBrush(liner)
pad.setTool(indigo, { pressure: false })
```

Pass a definition to `createDrawing` as `tool`, to `setBrush`, `setTool` or `addStroke`, or return it from `onStart`. `setTool(definition, overrides)` changes settings for the current tool. `pad.tool.preset` identifies the selected definition and `pad.brush` includes the overrides. `setBrush({ width: 24 })` keeps the selected preset. To change material settings, supply a new definition, for example `pad.setBrush(defineBrush({ ...indigo, wetness: 0.4 }))`.

### Brush mechanics

All tips support `colour`, `width`, `opacity` and the response controls below. The available tips are `watercolour`, `brush`, `monoline`, `soft` and `charcoal`. Each uses a built-in WebGL rendering method. A brush definition contains data only.

| Option | Watercolour default | Effect |
| --- | ---: | --- |
| `width` | 48 | Diameter in board units at half pressure with an upright, stationary tip and a linear pressure curve. |
| `colour` | `#216ca1` | Pigment colour in six-digit hex. |
| `opacity` | 0.88 | Maximum opacity of one wash. Painting another layer deepens the colour. |
| `pressureResponse` | 0.86 | Stronger pressure widens the tip and deposits more pigment. |
| `pressureCurve` | 1 | Pressure exponent from 0.1 to 5. Values above 1 give lighter marks at mid pressure. |
| `speedResponse` | 0.74 | Faster movement narrows the stroke and deposits less pigment. |
| `tiltResponse` | 0.85 | Leaning the pen broadens the tip. On a wash it also turns the elliptical footprint. |
| `flow` | 0.74 | Pigment deposited with each pass. |
| `wetness` | 0.68 | Dilution, edge softness and uneven colour within the wash. |
| `granulation` | 0.58 | Fine paper texture within the pigment. |
| `pooling` | 0.62 | Darkening along the wet edge. |

The last four controls apply only to watercolour. Opacity, response strengths and wash controls range from 0 to 1. Set a response strength to 0 to ignore that input. Input samples use board coordinates, pressure `p` from 0 to 1, optional monotonic `time` in milliseconds and optional PointerEvent `tiltX` and `tiltY` in degrees. Omit timing and tilt for a stationary, upright brush response.

The engine spaces overlapping imprints along the fitted curve, accumulates water and pigment separately and shades the wash against a fixed paper texture. This simulates the appearance of watercolour. There is no drying timer or fluid simulation between strokes. Committed strokes contain their settings and geometry, so restoring a snapshot requires no preset lookup.

## API

- `setTool(name, settings)` selects a tool for subsequent contact. Use `pen`, `pencil`, `marker` (highlighter), `watercolour`, `brush`, `monoline`, `soft` (airbrush), `charcoal`, `eraser` (whole strokes), `hand` or any figure. Colours use six-digit hex with a leading #. Width is positive in board units. Opacity runs from 0 to 1.
- `setColour(hex)`, `setThickness(width)` and `setOpacity(value)` update the active tool while preserving its other settings. Use `setBrush({ colour, width, opacity, pressure })` to update several settings together. Read `tool` for a copy of the active options and `brush` for the resolved brush including defaults.
- `on('toolChanged', listener)` sends a copy of the updated options on each tool or brush change. `subscribe(listener)` receives the event name `tool`, `edit` or `dispose`. Both return an unsubscribe function.
- `addStroke(samples, { tool: 'pen' })` accepts world coordinates and normalised pressure as `{ x, y, p }`. `addFigure(kind, from, to, settings)` accepts `line`, `arrow`, `box`, `ellipse`, `triangle` or `diamond`. Set `fill` to `none`, `tint` or `solid`. Set `snap` for equal sides or 45° angles.
- `hitTest(point, radius)` searches the board in world coordinates. Use `world(pad.camera, point)` to convert a canvas-local CSS point. `zoomTo(scale, anchor)` takes an optional canvas-local anchor. Use a zoom between 0.125 and 8. `setPaper` accepts `blank`, `dots`, `lines` or `grid`.
- `undo()`, `redo()`, `clear()` and `edit(before, after)` take part in the same history. Treat board objects as immutable. `onChange` receives committed edits. Use `onViewEnd` for camera changes.
- `finish()` commits the current gesture. `snapshot()` returns a copy of the committed items, camera and paper. It contains typed arrays and may include image bytes. Store it in IndexedDB or another format that preserves binary data. Restore it with `createDrawing(canvas, snapshot)`. Tool selection and undo history belong to the session.
- `await pad.exportPNG()` returns a flattened PNG Blob of the board and rejects for an empty board. Call `pad.dispose()` on unmount to remove event listeners, disconnect observers and release rendering resources.

The alpha API and snapshot schema may change. The engine does not read or write browser storage. Consumers can use `onStart` to decline a contact, choose a tool or supply a custom gesture.
