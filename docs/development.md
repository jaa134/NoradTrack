# Development and testing

Run these commands from the repository root. Use Node 24 from `.nvmrc`. If you use nvm, run `nvm use` first.

```sh
npm ci
npm run dev
```

Open the URL Nuxt prints. The bundled orbital catalog and textures are local. The optional NASA daily cloud layer uses the network. To try camera or location features on a physical phone, use a secure HTTPS origin and grant access on the device.

## Project structure

The [architecture notes](architecture.md) explain how the views share state, how the workers exchange data and how the app replaces the catalog.

| Directory                                                    | Contents                                                                          |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| [app/components](../app/components)                          | Views, controls and panels                                                        |
| [app/composables](../app/composables)                        | Keyboard controls, camera and canvas lifecycles, and forecast display             |
| [app/stores](../app/stores), [app/tracking](../app/tracking) | Shared state, catalog updates, forecasts, playback, preferences and device access |
| [app/lib](../app/lib)                                        | Orbital calculations, sky geometry, visibility and pass planning                  |
| [app/rendering](../app/rendering)                            | Cameras, Earth effects, orbit overlays and map rendering                          |
| [app/workers](../app/workers)                                | Background calculations and [typed messages](../app/types/workers.ts)             |
| [app/assets](../app/assets)                                  | Styles, bundled reference data and attribution                                    |
| [public](../public)                                          | Static textures, icons and the initial orbital catalog                            |
| [tests](../tests)                                            | Unit, Vue, browser, catalog and deployment tests with shared fixtures             |
| [hosting](../hosting)                                        | Static build preparation, server settings and optional catalog updates            |

## Earth imagery

[SpaceView](../app/components/SpaceView.vue) chooses rendering quality and updates the scene clock. [Tile selection](../app/rendering/terrain/selection.ts) reuses the last result until the camera, viewport, sampling mode or tile budget changes. Globe samples the entire viewport, including its perimeter, and picks the finest grid that fits the budget.

[Ride](../app/rendering/terrain/rideTiles.ts) shares the budget between native foreground tiles and wider tiles covering 2 × 2 cells. It prioritizes the center, then ranks the remaining tiles by how much detail they add to the area already covered. The shader filters along the viewing direction to preserve detail across the horizon.

On desktop, [Globe](../app/rendering/terrain/projection.ts) estimates how many pixels the world map needs at the center of the view. A large globe can upgrade to 4K at Fit Earth and load local tiles on the first zoom step. Smaller globes can wait another step. Compact screens keep the closer loading threshold.

The [cache](../app/rendering/terrain/cache.ts) downloads at most two tiles at a time and discards late images that no longer match the view. Globe and Ride share four slots on compact screens by default, nine at high quality and sixteen on desktops at least 2048 CSS pixels wide. The shader searches only the active slots.

The [texture layers](../app/rendering/terrain/layers.ts) upload 900 × 900 tiles to a fixed array. The [slot tables](../app/rendering/terrain/slots.ts) track which layers belong to the current and previous zoom levels. Each grid numbers tiles from zero. Ride stores horizon tiles above the native ID range and converts them back to grid IDs for downloads.

The previous level stays visible while its replacements load and fade in. If a replacement needs its parent’s slot, [tile storage](../app/rendering/terrain/storage.ts) temporarily saves the parent so the blend can finish. Globe, Ride and Satellite Map use the same [fade duration](../app/rendering/terrain/fade.ts) and skip the fade for reduced motion.

Globe and Map share [orbit colors and frame timing](../app/rendering/orbitSamples.ts). The [selected orbit](../app/rendering/orbitTrail.ts) reuses its geometry when the number of samples stays the same. Its opacity follows the simulation clock, including during rewind.

The [globe](../app/rendering/globe.ts) and [aurora](../app/rendering/aurora.ts) load their [GLSL shaders](../app/rendering/shaders) at build time. Flat clouds, cloud shadows and volumetric clouds share [cloud coverage sampling](../app/rendering/shaders/cloudCoverage.glsl). Keep the longitude gradients continuous at 180° and run the [antimeridian regression test](../tests/quality/visual.spec.ts) after changing texture sampling.

The [city lights shader](../app/rendering/shaders/cityLights.glsl) samples two mip levels of the global night map. The surface halo crosses tile boundaries and fades at close range. Local tiles still supply the sharp lights underneath. Light reaching the clouds comes from a fixed area of ground, independent of zoom.

The [ocean reflection](../app/rendering/shaders/ocean.glsl) estimates water coverage from the surface colors and reuses the cloud noise texture. The ripples follow Earth coordinates and fade below pixel size.

The [cloud lighting shader](../app/rendering/shaders/cloudLight.glsl) estimates where Earth blocks grazing sunlight. Volumetric clouds use the height of each sample already taken along the ray. Flat clouds estimate height from coverage.

The aurora draws two curtains per hemisphere in a single instanced mesh. In the [vertex shader](../app/rendering/shaders/aurora.vert.glsl), `minimumSectorStrength` controls the dim side of each oval before daylight and local activity affect its brightness.

The checked-in WebP assets are ready to serve. To reproduce the [surface tiles](../public/textures/surface), use the July 2004 topography and bathymetry and the 2016 grayscale night lights from the [NASA sources](calculations.md#credits). For each layer, decode the eight 21,600 px square JPEGs (A1 through D2) at half size. Cut each square into 12 × 12 tiles of 900 px. Number the 48 × 24 grid from zero, west to east starting at the northwestern corner.

- Sharpen the daytime RGB with an unsharp mask (radius 1.45, 66%, threshold 4). Pack night brightness `v` into alpha as `255 - 4 * round(32 * max(0, (v - 5) / 250) ** 0.84)`. The upper half of the alpha range preserves daylight color precision through the browser canvas. Save WebP at quality 81 with lossless alpha.
- Build the wider views in `surface/2`, `surface/4` and `surface/8` from groups of 2 × 2, 4 × 4 and 8 × 8 native tiles. Each group produces one 900 × 900 WebP. Join the tiles and resize RGB and alpha separately with Lanczos so night brightness cannot tint daytime terrain.
- Apply unsharp masks to the resized RGB (radius 1, 45%, threshold 4) and alpha (radius 1, 43%, threshold 2). For each alpha value `a`, use `255 - 4 * round(32 * min(1, (255 - a) / 128) ** power)` with powers 0.90, 0.82 and 0.78 respectively. Encode at quality 74 with lossless alpha. Number each grid from zero in the same order as the native mosaic.
- For the global `lights-*` maps, resize the grayscale source with Lanczos to 4096 × 2048, then derive the smaller sizes. Apply `255 * max(0, (v - 1) / 254) ** 0.77` to each size before encoding at quality 93.
- Keep the layout in [grid.ts](../app/rendering/terrain/grid.ts) and the alpha decoding in [surface.glsl](../app/rendering/shaders/surface.glsl) in sync. Change the asset path if the layout or encoding changes so cached images keep working with their original renderer.

## Atlas imagery

Globe and Ride use a separate [Atlas mosaic](../public/textures/atlas) generated from Natural Earth’s 1:10m [country outlines with lakes removed](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-0-countries/) (5.1.1) and [lakes and reservoirs](https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-lakes/) (5.0.0). Use the standard lakes download. The software globe, style thumbnail and Map fallback still use the original color maps.

The [tile cache](../app/rendering/terrain/cache.ts) reuses the Earth budgets and request limits. Changing style discards the current and previous grids. Outstanding responses belong to the requesting style. Ride on compact screens in Auto uses one Atlas zoom level for continuous borders.

To reproduce the Atlas files, follow the [same grid](../app/rendering/terrain/grid.ts) at spans 1, 2, 4 and 8.

- Project the source rings onto a longitude and latitude grid starting at 180° W, 90° N. Each 900 × 900 tile covers **899 intervals**. Write the common row and column to both neighbors, including the wrapped date line. Sample the separate 1024, 2048 and 4096 global maps at pixel centers.
- Find each sample's shortest distance to a polygon edge in grid units. Ignore the artificial segments closing polygons along the antimeridian and South Pole. Distances are positive on land and negative over water. Clamp to ±2, round to the nearest sixteenth and encode lossless RGB WebP.
- For signed distance `d`, red holds `(d + 2) / 4`, green holds `d + 0.5` and blue holds `1.15 - abs(d)`. Clamp each channel to 0–1 before converting to bytes. The [shader](../app/rendering/shaders/atlas.glsl) uses red for sharp close-ups, green and blue for distant land and border coverage. It draws the 15° grid separately.

## Chase spacecraft

The [catalog](../app/rendering/chase/catalog.ts) checks mission IDs first, then matches names to spacecraft families. Unmatched objects share a generic satellite. The [reference list](calculations.md#spacecraft-references) describes the source for each design.

### Cameras and lighting

The [renderer](../app/rendering/chase/renderer.ts) draws the spacecraft after Earth, using a separate camera. This keeps small parts visible and lets users zoom in on the model while geographic labels stay anchored to Earth. The [Earth camera](../app/composables/useSpaceCamera.ts) adjusts its near plane with distance to keep clouds separate from the surface at GPS altitude.

The [lighting shader](../app/rendering/shaders/spacecraft.glsl) samples the existing day and cloud maps along the reflected view direction. Both the spacecraft and the [solar halo](../app/rendering/space.ts) use the [visible fraction of the Sun](../app/rendering/solarDisc.ts), each from its own position. [Shadows](../app/rendering/chase/lighting.ts) update when the Sun or spacecraft rotates. Orbiting a paused spacecraft reuses the shadow map.

### Loading and graphics quality

The [model controller](../app/rendering/chase/model.ts) starts a [download](../app/rendering/chase/assets.ts) when the camera moves into Chase. It reuses the current model across camera changes and cancels obsolete requests. While a replacement loads, the current model keeps its shadow resolution. Browsing the catalog and viewing Globe require no model downloads.

The [transition](../app/rendering/chase/reveal.ts) runs on display time so it can finish while playback is paused.

- After 150 ms the [preview shader](../app/rendering/shaders/spacecraftPreview.glsl) cools the model’s colors and moves a soft band of light across it. Reduced motion skips the band.
- The renderer draws the detailed model once at zero opacity to prepare its textures before the 320 ms dissolve. Fast downloads skip the preview and use a shorter fade.
- If the download fails, the preview returns to its original colors. If an upgrade fails, the current model stays visible.

| Model             |    Compact |   Standard |       High |
| ----------------- | ---------: | ---------: | ---------: |
| ISS               |    1.13 MB |    2.58 MB |    5.41 MB |
| Hubble            |     346 KB |     494 KB |     737 KB |
| Tiangong          |     484 KB |     663 KB |     892 KB |
| Gravitas          |     231 KB |     342 KB |     573 KB |
| YAM-3, 5, 6       |     207 KB |     312 KB |     520 KB |
| YAM-7             |     195 KB |     293 KB |     495 KB |
| YAM-8, 9          |     256 KB |     372 KB |     580 KB |
| YAM-10 through 19 |     315 KB |     455 KB |     687 KB |
| LAGEOS            |     560 KB |     876 KB |    1.14 MB |
| Other families    | 117–239 KB | 177–371 KB | 268–583 KB |
| Generic           |     160 KB |     258 KB |     452 KB |

The shadow maps are 512, 1,024 and 2,048 pixels square respectively. The largest textures are 1,024, 2,048 and 3,072 pixels wide. Light graphics, Battery saver and automatic data saving use the [lightweight previews](../app/rendering/chase/previews/index.ts) alone.

### Adding a spacecraft

1. Register the filename and mission IDs or family pattern in the [catalog](../app/rendering/chase/catalog.ts). Add a matching builder to the appropriate [preview family](../app/rendering/chase/previews) using the [shared parts](../app/rendering/chase/previews/parts.ts).
2. Center the preview and detailed mesh on the origin at a span of roughly 12 units. Align panel wings with the X axis when possible.
3. Preserve thin edges and texture coordinates during simplification. Bake ambient occlusion into vertex colors and combine the parts into a single mesh with one material.
4. Embed WebP maps for base color, normals and combined roughness and metalness. Use Meshopt compression and keep the [source credit](calculations.md#credits) in each [GLB](../public/models). Export all three variants with the suffixes `-compact.glb`, `-standard.glb` and `-high.glb`.

The [catalog tests](../tests/unit/spacecraftCatalog.test.ts) check mission matching, graphics tiers and file coverage. The [asset tests](../tests/unit/spacecraft.test.ts) decode every mesh and check vertex indices, embedded WebP headers, preview bounds, download sizes and triangle counts.

The [loading tests](../tests/unit/chase.test.ts) cover replacement, cancellation and recovery. The [rendering tests](../tests/unit/chaseRendering.test.ts) cover shadows, transitions and drawing failures.

The [Chase browser tests](../tests/e2e/chase.spec.ts) verify that desktop and mobile browsers draw the selected mesh. The [visual tests](../tests/quality/visual.spec.ts) check the ISS transition during paused playback and cloud stability at GPS altitude.

## Ride locations

The [Ride atlas](../app/assets/data/ridePlaces.json) loads on demand when Ride has a position and geographic labels are enabled. It uses the [Natural Earth countries](https://www.naturalearthdata.com/downloads/50m-cultural-vectors/50m-admin-0-countries-2/) at 1:50m (5.1.1), [marine areas](https://www.naturalearthdata.com/downloads/50m-physical-vectors/) at 1:50m (5.1.0) and [populated places](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-populated-places/) at 1:10m (simple, 5.1.2). The [source data is public domain](https://www.naturalearthdata.com/about/terms-of-use/).

To rebuild the lookup, draw the marine polygons in ascending scale rank, then countries from largest vertex count to smallest on an equirectangular grid. Sample the center of each ⅛° cell, starting in the northwest. Region zero means open water. Each of the 1,440 rows holds pairs of exclusive east column and region index. The final edge is 2,880.

Include matching country codes for capitals, world cities and places with `pop_max` of at least 100,000. Sort city rows south to north and store the name, longitude, latitude, country index and priority. Priority is the population rounded to thousands, with a minimum of 800 for national capitals.

Island anchors come from the Island features in the Natural Earth 1:10m [physical labels](https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-physical-labels/) (5.0.0). Intersect each feature with the country polygons, select a representative interior point in its largest land intersection and sort by descending intersection area.

The [label layout](../app/rendering/rideLabelLayout.ts) keeps existing cities during small camera movements. It fills available positions by priority, leaving room for the horizon, spacecraft, controls and other labels. With fewer than three cities, up to two quieter geographic labels can appear. For a tap on the surface, the [lookup](../app/lib/ridePlaces.ts) finds the closest city within 75 km or falls back to the region.

## Map imagery

[Map](../app/components/MapView.vue) uses a [longitude and latitude grid](../app/rendering/basemap/grid.ts) in EPSG:4326. OpenLayers starts at the widest overview, so its four levels correspond to tile spans 8, 4, 2 and 1. The [base layers](../app/rendering/basemap/layers.ts) keep a global image under Satellite tiles while they load or if a request fails.

Satellite shares Globe’s WebP files. Save the daytime image as lossy WebP (`VP8 ` chunk) with a separate optional `ALPH` chunk for night lights. The [daylight loader](../app/rendering/basemap/daylight.ts) sends only the color chunk to the browser for decoding. Map draws twilight separately.

[Dark and Light](../app/rendering/basemap/atlas.ts) share a vector layer. The [polygon data](../app/assets/data/atlasPolygons.json) comes from `src/public/data/countries.geo.json` at commit `0487af1`. To regenerate it, flatten the Polygon and MultiPolygon features into a list of polygons, retain their interior rings, clamp coordinates to the world extent, round to four decimal places and remove consecutive duplicate points.

## Launch screen

Nuxt serves the [launch screen](../app/spa-loading-template.html) in the initial HTML. Keep this template valid without JavaScript. [Vue](../app/components/LaunchScreen.vue) reuses it with the catalog status in the default slot. The explorer opens on the first position update or a catalog error. After five seconds it opens even if the catalog is still loading.

The inline SVG fits its orbital paths to the viewport. Non-scaling strokes keep the moving lights round on phones and ultrawide screens. The [animation](../app/assets/css/intro.css) starts when Vue takes over and stays off when the visitor prefers reduced motion.

## Icons and link previews

The [browser icon](../public/favicon.svg) uses a bold orbit for small tabs. Export it at 16 and 32 px for the PNGs in `public/icons/` and at 16, 32 and 48 px for `public/favicon.ico`. Keep the transparent [header mark](../public/orbit.svg) separate.

The [home-screen artwork](images/app-icon.svg) has an opaque background. Export the full square at 180 px for Apple and at 192 and 512 px for the [manifest](../public/site.webmanifest). For the 512 px maskable version, scale the centered orbit group to 78% while keeping the full background.

[Nuxt](../nuxt.config.ts) includes the social tags in the static HTML. The [1200 × 630 sharing card](../public/social-card.jpg) uses the globe’s Earth, night and cloud textures with an Inter wordmark. Keep the social image URL absolute and update the site URL if the production domain changes.

## Linting and formatting

`npm run check` runs the [three CI stages](ci.md#run-all-or-part-of-the-checks) locally.

1. `npm run check:code` runs ESLint, formatting and type checks, and Vitest coverage.
2. `npm run test:deploy` runs the [catalog and publisher tests](#deployment-tests). This is the only stage that needs PHP.
3. `npm run check:site` builds the static site, verifies the files and runs [Playwright](#playwright-tests).

For app development without PHP, run the first and third commands separately.

| Command                | Purpose                                                                  |
| ---------------------- | ------------------------------------------------------------------------ |
| `npm run lint`         | Check Vue, TypeScript and JavaScript. ESLint warnings fail the check.    |
| `npm run lint:fix`     | Apply available ESLint fixes.                                            |
| `npm run format:check` | Check formatting without rewriting files.                                |
| `npm run format`       | Format source, tests, documentation and configuration.                   |
| `npm run typecheck`    | Check the Nuxt app, test configuration, unit tests and Playwright tests. |
| `npm run build`        | Generate the static site and prepare the hosting files.                  |
| `npm run preview`      | Serve the last build on localhost.                                       |

Run `npm run format` to apply Prettier and ESLint spacing rules. Use `npm run lint:fix` for other lint fixes. Prettier uses a 120-column print width, double quotes, semicolons, one attribute per line and indented Vue scripts and styles. Generated output, the lockfile, static assets and compact data files are excluded.

ESLint adds blank lines after imports, around functions and larger blocks, and between Vue sections. Keep short declarations together when they serve the same purpose. Leave a blank line when the subject changes, such as moving from camera controls to lighting. In templates and stylesheets, separate groups of controls and individual CSS rules.

When you run `npm ci` in a Git checkout, Husky installs the repository hooks. The pre-commit hook formats staged files, applies ESLint fixes and tidies any imports ESLint rewrites. Commitlint checks messages against Conventional Commits.

## Unit tests and coverage

```sh
npm test
npm test -- tests/unit/workers.test.ts
npm run test:coverage
```

Vitest discovers `*.test.ts` files under `tests/unit` and `tests/components`. Vue Test Utils mounts actual components in jsdom. The second command runs one file. Coverage writes a terminal summary and an HTML report at `coverage/index.html` after a local run. It measures TypeScript in `app/`, including unimported modules. The percentages apply to TypeScript modules. Component tests cover Vue markup and Playwright verifies the generated site in real browser engines.

- **Orbital calculations** use [a fixed Tiangong record](../tests/fixtures/denver.csv), independently calculated reference positions, eclipse transitions and grazing passes. These tests do not fetch the latest catalog.
- **Workers and tracking** cover transferred buffers, compact sky frames, Radar, train detection, superseded predictions, retries, cached data and playback. See [worker tests](../tests/unit/workers.test.ts), [catalog tests](../tests/unit/catalog.test.ts) and [forecast tests](../tests/unit/forecast.test.ts).
- **Device and rendering behavior** covers preferences, camera and compass cleanup, scene input, terrain downloads and fallback imagery. Device access and requests are simulated.

[Coverage thresholds](../vitest.config.ts) apply on every `npm run check`, including CI. Global minimums are 70% statements, 60% branches, 80% functions and 72% lines. Workers and tracking together must reach 88% statements, 75% branches, 90% functions and 90% lines.

Run `npm run test:catalog` with PHP CLI 8.1 or newer and ctype. The tests use temporary files and simulated HTTP responses. CI includes these in the deployment tests. The development server only requires Node. Both PHP and TypeScript read the [catalog acceptance cases](../tests/fixtures/catalog-limits.json).

Use PascalCase for types, `import type` or inline `type` for type imports, and descriptive names for numbers that express policies or units. The [Nuxt config](../nuxt.config.ts) enforces explicit return paths, override declarations and switch fallthrough checks in addition to strict TypeScript.

## Deployment tests

Run `npm run test:deploy` on macOS or Linux with Bash, Git, curl and PHP CLI 8.1 or newer with `ctype`.

The tests run the PHP catalog tools, exercise first and repeat releases in temporary Git repositories, and check that the publisher preserves the newest valid CSV.
They also cover stale builds, invalid artifacts and live verification failures. They need no hosting credentials or external network access.

After `npm run build`, use `npm run verify:release` to validate the files that [CI](../.github/workflows/ci.yml) packages.
The [Hostinger guide](../hosting/README.md) covers the production environment and live checks.

## Playwright tests

Install the browser engines once after `npm ci` and repeat after upgrading Playwright.

```sh
npx playwright install chromium firefox webkit
npm run build
npm run test:e2e
```

On a Linux machine missing browser libraries, use `npx playwright install --with-deps chromium firefox webkit`.

The [configuration](../playwright.config.ts) starts a preview of the current static build at `http://127.0.0.1:4173/` and stops it after the run.
Leave that port free and `TRACKER_URL` unset to test a local build.
`npm run test:browser` runs the Chromium desktop and touch flows only.

Desktop flows run in Chromium, Firefox and WebKit. Chromium also exercises touch, device permissions and fault recovery. All use a fixed clock on 19 December 2026 and the Denver time zone. The forecast tests use the bundled catalog for that date. Camera and compass inputs are synthetic. The browser checks cover all five views, search and keyboard focus, saved favorites, forecast filters, pass previews, calendar downloads, link privacy and recovery from catalog and worker failures. The WebGL recovery case skips when the browser lacks the context-loss extension.

| Task                                                        | Command                                                        |
| ----------------------------------------------------------- | -------------------------------------------------------------- |
| Run one layout                                              | `npm run test:e2e -- --project=mobile` or `--project=chromium` |
| Run one feature                                             | `npm run test:e2e -- --grep "Tonight"`                         |
| Inspect the last report and failure traces                  | `npx playwright show-report`                                   |
| Reuse a fresh build, including after `npm run check`        | `npm run test:e2e`                                             |
| Test an existing local preview without starting a server    | `TRACKER_URL=http://127.0.0.1:4141/ npm run test:e2e`          |
| Save optional screenshots and stress repeated view switches | `SHOTS=/tmp/noradtrack CYCLES=25 npm run test:e2e`             |

The environment variable examples use a POSIX shell. Use `npm run test:browser` with a `file:///` URL for the offline preview. HTTP-only checks are skipped. Playwright saves screenshots and traces for failures in `test-results/` and writes its HTML report to `playwright-report/`. CI runs all projects against the verified build and saves the Playwright report for seven days.

## Browser quality checks

| Command                    | What to review                                                                                                                                                                                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run test:a11y`        | Axe checks WCAG 2.0 and 2.1 A and AA rules on Globe, Layers, the observation form and Tonight at phone and desktop widths. Also check keyboard and screen-reader use manually.                                                                                                  |
| `npm run test:visual`      | Compare the expanded Layers and observation panels with the [reference screenshots](../tests/quality/snapshots). The tests pin the font and clock and isolate the panel from the moving globe. macOS and Linux have separate baselines because they rasterize text differently. |
| `npm run test:performance` | Check cold startup, forecast completion, worker count and resource cleanup on the local preview. Open the Playwright report for JSON measurements.                                                                                                                              |

To review a visual change, open the failed test's expected, actual and difference images. After confirming an intentional change, run `npm run test:visual -- --update-snapshots=all` and review the four PNGs for your platform. Repeat on the other platform when a change affects both. Normal runs never write new baselines.

The [performance suite](../tests/quality/performance.spec.ts) estimates compressed bytes by applying gzip to text and counting binary files at their original size. It measures the first worker result and the WebGL draw of the full catalog separately. The phone run uses a 390 × 844 viewport with fourfold CPU throttling. The timings describe a local test environment. Check actual network speed and device behavior separately.

| Budget                                     | Desktop |   Phone |
| ------------------------------------------ | ------: | ------: |
| Initial compressed payload                 | 2.8 MiB | 2.3 MiB |
| First positions                            |     6 s |    10 s |
| First satellite draw                       |     8 s |    12 s |
| Tonight results including the train search |    10 s |    18 s |

After one warm-up cycle, four more Globe → Map → Radar → Sky cycles must retain less than 12 MiB of additional JavaScript heap and 6 MiB of additional backing storage after garbage collection. Worker counts must remain stable and all globe contexts must be released on exit. Recheck these limits against representative devices and CI runs before adjusting them.
