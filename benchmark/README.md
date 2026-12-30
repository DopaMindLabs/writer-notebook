# Notebook renderer measurements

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
