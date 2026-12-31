# Notebook renderer measurements

## Handwriting at different speeds

Open [the replay](https://writer-notebook.vercel.app/benchmark/handwriting/) or run `npm run build:web` and `npx playwright test tests/handwriting.spec.ts --workers=1`. The two browsers run separately to avoid competing for frames.

The replay starts with “logic” in six separate strokes. The loop of the “o” follows a quick lift after the “l”. The “g” has a second loop and the “i” has a separate dot. The longer sample uses 11 paths for “A quick note.”, including a separate dot, crossbars and full stop.

The pen slows at bends, accelerates on straighter sections and presses harder on downstrokes. Each pass samples the same path at 240 samples per second, with shorter or longer pauses between strokes. This rate and the movement model are test inputs. Neither comes from a recorded Apple Pencil session.

Elapsed time determines which samples to deliver together. A delayed frame gets more samples without skipping contacts. The test sends pen pointer events through the editor's input, smoothing, drawing and spatial indexing code. Only synthetic strokes go through the editor's save routine into a separate test database. Replay starts on a blank page. The older stress test below exercises a populated notebook.

Each row reports completed strokes, the 95th percentile and the longest animation frame interval immediately following a batch of pen events, including lifts. The measurement includes the animated stylus and readouts. It excludes idle intervals during pauses and cannot measure physical contact-to-screen latency.

[Try Pencil](https://writer-notebook.vercel.app/benchmark/handwriting/#pencil) counts incoming pen downs, ups and cancellations separately from completed strokes. When the browser labels a touch as a stylus, a separate counter shows how many such touch starts it reported. These and pen downs can describe the same contacts. Compare the counts without adding them. A new down closes an unfinished stroke. A pressed move can recover a missing down. A cancellation can leave partial ink. A contact that generates no input at all is invisible to the page. Test marks never enter either database.

## Handwriting in the editor

Run `npm run build:web` and `npm run bench:ink` after installing the Playwright browsers. The script runs the built editor in fresh, local browser profiles. To compare against an earlier build, set `BENCH_DIST` to its absolute output directory.

The test starts with 1,024 small strokes on a 1,024 × 768 viewport at 2× pixel density. It draws 72 short strokes across tile boundaries, discards 12 warm-ups, then traces a continuous 600-move stroke at four samples per frame. Four further strokes each revisit the same small area for 135 frames. Both builds saved all 1,101 strokes.

### Repeated strokes and pauses

The following headless Linux runs compare `d7ba3b1` with the smaller pen preview and incremental rendering of opaque ink. The 95th percentile describes slower frames. The maximum retains occasional stalls that the percentile misses. Intervals are in milliseconds.

| Test | WebKit 27.2 before, p95 / max | WebKit after | Chromium 158 before, p95 / max | Chromium after |
| --- | ---: | ---: | ---: | ---: |
| Short pen lifts, 60 samples | 22 / 79 | 17 / 21 | 16.7 / 33.4 | 16.8 / 16.8 |
| Last 60 frames of the long stroke | 17 / 38 | 19 / 44 | 16.7 / 16.8 | 16.8 / 33.3 |
| Repeated crossings, 540 frames | 20 / 37 | 17 / 65 | 16.8 / 66.7 | 16.7 / 49.9 |

These are single runs. WebKit's short-stroke results improved, while long strokes still showed occasional slow frames. Physical Pencil latency needs an iPad test.

### Earlier comparison

The earlier workload ended before the four repeated crossings. Both builds saved all 1,097 strokes.

| Metric in ms, median / p95 | WebKit 27.2 before | WebKit after | Chromium 158 before | Chromium after |
| --- | ---: | ---: | ---: | ---: |
| Slower of the two frame intervals around pen lift | 76 / 163 | 17 / 20 | 16.7 / 16.8 | 16.7 / 16.8 |
| Synchronous work at pen lift | 2 / 5 | <1 / 2 | 19.8 / 26.7 | 0.4 / 0.6 |
| Synchronous work per frame in the last 60 frames of the long stroke | 1 / 3 | <1 / 1 | 10.3 / 15.9 | 0.2 / 0.3 |

These are individual headless Linux runs of `d443c09` and the incremental ink renderer. Frame intervals use animation timestamps. Work timings use elapsed time in event dispatch and editor frame callbacks and exclude deferred drawing. WebKit reported some times as zero at millisecond resolution. The slowest measured pen-lift interval in the revised WebKit run was 57 ms. The synthetic events cannot measure physical Apple Pencil latency, display scan-out or the quality of a device's predictions.

## Cached tile navigation

Run `npm run build:web`, then `npm run preview` and open `/benchmark/`. Tap **Run on this device** and keep the tab visible. The test only uses synthetic tiles. It never opens the notebook database.

Each isolated Vite 8.4.6 build contains RBush 4.0.1 and the same four pre-drawn 512 × 512 tiles. These are comparison fixtures, not the full editor. The camera moves and zooms over a 1,024 × 1,024 surface. We wait 20 frames and then record 120 consecutive requestAnimationFrame intervals. The p95 is the 114th value in ascending order. The figures below come from one headless Linux run per browser, with software WebGL in Chromium. They are not measurements of iPad hardware.

| Renderer | All JS, kB | JS loaded, kB | All gzip, kB | Chromium median / p95, ms | WebKit median / p95, ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Canvas 2D | 7.2 | 7.2 | 2.9 | 16.7 / 16.8 | 17 / 19 |
| OGL 1.0.11 | 56.5 | 56.5 | 16.7 | 16.7 / 16.8 | 17 / 17 |
| Konva Core 10.14.0 | 118.3 | 118.3 | 36.4 | 16.7 / 16.7 | 17 / 17 |
| PixiJS 8.24.0 WebGL, extensions skipped | 382.4 | 317.1 | 108.6 | 16.7 / 16.7 | 17 / 17 |
| PixiJS WebGL, default extensions | 382.4 | 382.3 | 108.6 | 16.7 / 16.8 | 17 / 17 |
| PixiJS Application | 540.1 | 389.3 | 159.8 | 16.7 / 16.8 | 17 / 17 |
| PixiJS WebGL with pixi-viewport 7.1.1 | 436.9 | 436.9 | 120.2 | 16.7 / 16.7 | 17 / 19 |

One kB is 1,000 bytes. Loaded size sums the minified chunks requested in the test. The browser requests the same chunks in both runs. Gzip represents the sum of all JavaScript files compressed individually at level 9. Chromium 158 and WebKit 27.2 showed comparable frame pacing across these small scenes. This test does not isolate GPU time, simulate handwriting, or measure input-to-display latency. It does support starting with the smallest option for this workload.

## Spatial queries

`npm run bench:index` measures the editor's RBush lookup plus stroke ordering. It builds 12-point strokes in a 20,000 × 20,000 world, warms up with 100 queries, then samples 1,000 random 512 × 512 regions. The seeded workload is uniform. Dense handwriting can return many more strokes per region.

| Strokes | Index construction | Average hits | Median query | p95 query |
| ---: | ---: | ---: | ---: | ---: |
| 10,000 | 19.4 ms | 7.93 | 0.0114 ms | 0.0218 ms |
| 50,000 | 59.9 ms | 39.62 | 0.0161 ms | 0.0251 ms |

This Node 24 run excludes IndexedDB loading, stroke generation and rasterisation. To evaluate handwriting, also use a physical iPad with a compatible Apple Pencil. Try slow diagonals, small loops, light and heavy pressure, and writing with your palm down. Test offline reopening with a disposable note.
