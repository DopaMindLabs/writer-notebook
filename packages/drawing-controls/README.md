# @dopamindlabs/drawing-controls

Four independent, skinnable controls for the web. Use any subset with your own state, actions and rendering. The package ships ES modules, TypeScript declarations, scoped styles and Lucide icons. There are no runtime npm dependencies. Mounting a view requires a browser with Shadow DOM. You can create the controls and use their state and commands without a DOM.

## Install

```sh
npm install ./dopamindlabs-drawing-controls-0.1.0-alpha.2.tgz
```

Serve the installed package over HTTP and open `example.html` to try all four controls on an SVG. The example uses its own in-memory palettes.

## Start with one control

```ts
import { createColourWheel } from '@dopamindlabs/drawing-controls/colour-wheel'

const wheel = createColourWheel({
  colour: '#235b50',
  onChange({ colour }) {
    document.body.style.setProperty('--brand', colour)
  },
})
wheel.mount(document.querySelector<HTMLElement>('#picker')!)
```

Import only the subpaths you use. The root and `/ui` export the same factories together.

| Import suffix | Factory | Host receives |
| --- | --- | --- |
| `/toolbar` | `createToolbar({ tools, active, onSelect })` | The selected ID or an explicit action |
| `/colour-wheel` | `createColourWheel({ colour, onChange, onApply })` | A copy of `{ colour, width, opacity }` |
| `/palettes` | `createPaletteManager({ presets, colour, onSelect })` | The chosen hex colour |
| `/zoom` | `createZoomControls({ min, max, value, step, onChange, onFit })` | A scale factor or a fit request |

Each instance has `mount(parent)`, `element`, `setTheme(theme)`, `unmount()` and `dispose()`. Mount appends a new host to the given element and returns it. Unmount keeps state for remounting. Dispose removes the view and subscriptions permanently. Multiple instances can share a page. Use `inline: true` to remove the panel frame when placing a control in your own container.

## Compose controls

```ts
import { createToolbar, createPaletteManager, createZoomControls } from '@dopamindlabs/drawing-controls'

const toolbar = createToolbar({
  label: 'Layers',
  active: 'title',
  tools: [
    { id: 'title', label: 'Title' },
    { id: 'outline', label: 'Outline' },
    'divider',
    { id: 'print', label: 'Print', action: () => window.print() },
  ],
  onSelect(id) {
    document.body.dataset.layer = id
  },
})
const palettes = createPaletteManager({
  colour: wheel.value.colour,
  presets: [{ name: 'Greens', colours: ['#235b50', '#a8cfb2'] }],
  onSelect(colour) {
    wheel.setColour(colour)
    document.body.style.setProperty('--brand', colour)
  },
})
const stop = wheel.subscribe(({ colour }) => palettes.setColour(colour))
const zoom = createZoomControls({
  value: 1, min: 0.25, max: 4, step: 2,
  onChange(factor) {
    document.body.style.setProperty('--scale', String(factor))
  },
})
toolbar.mount(document.body)
palettes.mount(document.body)
zoom.mount(document.body)
// Call stop() when removing the binding.
```

### Toolbar

Use any unique ID starting with a letter, followed by letters, digits, underscores or hyphens. Supply `{ id, label, icon?, disabled?, action? }` or use a string. The strings `pen`, `pencil`, `marker`, `eraser`, `hand`, `draw`, `undo` and `redo` include an icon and label. They carry no built-in command. Use the string `divider` for spacing. An item with `action` runs its callback and keeps the current selection.

Use `activate(id)` to simulate a press, `setActive(id | null)` to update the selection silently, and `active` to read it. Use `setDisabled(id, value)`, `setExpanded(id, value)` and `update(id, { label, icon, disabled })` for individual buttons. `subscribe(listener)` observes selections and returns an unsubscribe function. Set `orientation: 'vertical'` for a column. Arrow keys, Home and End move focus.

### Colour wheel

`setColour(hex)` and `setValue(partial)` update the view silently. Read `value` for a copy or use `subscribe(listener)` for user changes. Hex colours accept three or six digits with an optional leading #. Output uses six lowercase digits and a leading #. Opacity ranges from 0 to 1. Pass `width` or `opacity` to include those inputs. Use `configure({ label, showColour, showWidth, showOpacity, min, max, step })` to change the view and width range. Providing `onApply` adds a confirmation button.

### Palette manager

Use `setColour(hex)` to update the highlighted colour silently. Read `colour`, `palettes`, `index`, `current`, `editable` and `custom`. Use `select(index)`, `create(name, firstColour?)`, `save(colour?)`, `remove(index)`, `rename(name)`, `delete()` and `resetView()`. Creating a palette selects it. Saving from a read-only preset adds the colour to Favourites. Pass `presets: []` to start with Favourites alone.

Palettes live in memory by default. To manage persistence yourself, listen with `subscribe(() => persist(palettes.serialise()))` and restore with `saved`. Use the same preset order for restore. Alternatively, set a unique `storageKey` to opt into local storage. Pass `storage` with `getItem` and `setItem` for a custom store. `onStorageError` reports failures while in-memory editing continues.

### Zoom

`setValue(factor)` updates the display silently. `value` reports the clamped factor. Use `subscribe(listener)` to listen for user changes. The step is a multiplier greater than one. The percentage button requests a factor of one. Supplying `onFit` adds a fit button. The host calculates the new scale and calls `setValue`.

## Skinning

Set `theme` at creation or replace it with `setTheme`. Pass an empty object to return to inherited styles. Theme properties map to CSS custom properties such as `buttonRadius` to `--drawing-button-radius`. All values are CSS strings. The available keys are `surface`, `foreground`, `accent`, `active`, `hover`, `muted`, `field`, `border`, `danger`, `scheme`, `font`, `shadow`, `radius`, `buttonRadius`, `buttonSize`, `gap`, `iconSize`, `iconStroke`, `panelWidth` and `panelHeight`.

```css
#picker {
  --drawing-accent: #714937;
  --drawing-button-radius: 6px;
}
#picker [data-drawing-ui]::part(wheel) { outline: 1px solid #0002 }
[data-drawing-ui]::part(swatch-dot) { border-radius: 4px }
[data-drawing-ui]::part(tool-title) { font-weight: bold }
```

Use the `icon(name)` option to return a fresh element or leave the default in place by returning undefined. A tool can also define its own `icon()` factory. Exposed parts include `toolbar`, `tool`, `tool-<id>`, `divider`, `icon`, `icon-<name>`, `colour-wheel`, `wheel`, `reticle`, `hex`, `width`, `opacity`, `palette-manager`, `collection`, `swatch`, `swatch-dot` and `percent`.
