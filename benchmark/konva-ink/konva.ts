import Konva from 'konva/lib/Core'
import { Circle } from 'konva/lib/shapes/Circle'
import { Line } from 'konva/lib/shapes/Line'
import type { Camera, Notebook, Sample, Stroke } from '../../src/ink.ts'
import type { Sheet } from '../../src/render.ts'
import { smoothCurve } from './curve.ts'

type Ink = NonNullable<Parameters<Sheet['preview']>[1]>

function coordinates(points: Sample[], prediction?: Sample) {
  const values: number[] = []
  for (const p of points) values.push(p.x, p.y)
  if (prediction) values.push(prediction.x, prediction.y)
  return values
}

// A single tap needs its own dot. A zero-length line can be skipped.
function mark(ink: Ink, curve?: number[]) {
  if (ink.points.length === 1 && !ink.prediction) {
    const { x, y } = ink.points[0]
    return new Circle({ x, y, radius: ink.width / 2, fill: ink.colour, listening: false })
  }
  return new Line({
    points: curve ?? coordinates(ink.points, ink.prediction),
    stroke: ink.colour,
    strokeWidth: ink.width,
    bezier: !!curve,
    tension: curve ? 0 : 0.35,
    lineCap: 'round',
    lineJoin: 'round',
    listening: false,
    perfectDrawEnabled: false,
  })
}

export function konvaSurface(
  container: HTMLDivElement,
  book: Notebook,
  camera: Camera,
  curveFor?: (stroke: Stroke) => number[],
) {
  // The notebook's input handler owns pen capture and multi-touch. Avoid
  // a second event stream, hit testing and a scheduled draw on every move.
  Konva.autoDrawEnabled = false
  Konva.pixelRatio = Math.min(3, devicePixelRatio || 1, Math.sqrt(9e6 / (innerWidth * innerHeight)))
  const stage = new Konva.Stage({
    container,
    width: innerWidth,
    height: innerHeight,
    listening: false,
  })
  const paper = new Konva.Layer({ listening: false })
  const live = new Konva.Layer({ listening: false })
  stage.add(paper, live)
  const lines = new WeakMap<Stroke, Line | Circle>()
  let draft: Line | Circle | undefined

  function preview(ink?: Ink) {
    if (!ink) {
      if (!draft) return
      draft.destroy()
      draft = undefined
      live.clear()
    } else {
      const curve = curveFor && smoothCurve(ink.points, camera.zoom)
      if (curve && ink.prediction) {
        // Only extend the tip. Predictions never influence a measured bend.
        const { x, y } = ink.prediction
        curve.push(curve.at(-2)!, curve.at(-1)!, x, y, x, y)
      }
      if (draft instanceof Line) draft.points(curve ?? coordinates(ink.points, ink.prediction))
      else {
        draft?.destroy()
        draft = mark(ink, curve)
        live.add(draft)
      }
      live.drawScene()
    }
  }

  return {
    preview,
    invalidate: undefined, // Konva has no raster tiles to invalidate.
    resize() {
      stage.size({ width: innerWidth, height: innerHeight })
    },
    append(stroke: Stroke) {
      preview()
      const node = mark(stroke, curveFor?.(stroke))
      lines.set(stroke, node)
      paper.add(node)
      node.drawScene()
    },
    draw(omitted: Set<Stroke>) {
      const { x, y, zoom } = camera
      stage.position({ x: -x * zoom, y: -y * zoom })
      stage.scale({ x: zoom, y: zoom })
      paper.removeChildren()
      const visible = book.inBox({
        minX: x,
        minY: y,
        maxX: x + innerWidth / zoom,
        maxY: y + innerHeight / zoom,
      })
      for (const stroke of visible) {
        if (omitted.has(stroke)) continue
        let node = lines.get(stroke)
        if (!node) {
          node = mark(stroke, curveFor?.(stroke))
          lines.set(stroke, node)
        }
        paper.add(node)
      }
      paper.drawScene()
    },
    destroy() {
      stage.destroy()
    },
  }
}
