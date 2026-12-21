# Development and testing

Run these commands from the repository root. Use Node 22.22.0 from `.nvmrc`. If you use nvm, run `nvm use` first.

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

## Icons and link previews

The [browser icon](../public/favicon.svg) uses a bold orbit for small tabs. Export it at 16 and 32 px for the PNGs in `public/icons/` and at 16, 32 and 48 px for `public/favicon.ico`. Keep the transparent [header mark](../public/orbit.svg) separate.

The [home-screen artwork](images/app-icon.svg) has an opaque background. Export the full square at 180 px for Apple and at 192 and 512 px for the [manifest](../public/site.webmanifest). For the 512 px maskable version, scale the centered orbit group to 78% while keeping the full background.

[Nuxt](../nuxt.config.ts) includes the social tags in the static HTML. The [1200 × 630 sharing card](../public/social-card.jpg) uses the globe’s Earth, night and cloud textures with an Inter wordmark. Keep the social image URL absolute and update the site URL if the production domain changes.

## Linting and formatting

`npm run check` runs ESLint, verifies Prettier formatting, checks the app and test types, checks Vitest coverage and builds the static site. Run [Playwright](#playwright-tests) separately for browser coverage.

| Command                | Purpose                                                                  |
| ---------------------- | ------------------------------------------------------------------------ |
| `npm run lint`         | Check Vue, TypeScript and JavaScript. ESLint warnings fail the check.    |
| `npm run lint:fix`     | Apply available ESLint fixes.                                            |
| `npm run format:check` | Check formatting without rewriting files.                                |
| `npm run format`       | Format source, tests, documentation and configuration.                   |
| `npm run typecheck`    | Check the Nuxt app, test configuration, unit tests and Playwright tests. |
| `npm run build`        | Generate the static site and prepare the hosting files.                  |
| `npm run preview`      | Serve the last build on localhost.                                       |

Run `npm run format` before `npm run lint:fix` so ESLint sees the final line breaks. Prettier uses a 120-column print width, double quotes, semicolons, one attribute per line and indented Vue scripts and styles. Generated output, the lockfile, static assets and compact data files are excluded.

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

Run `npm run test:catalog` with PHP CLI 8.1 or newer and ctype. The tests use temporary files and simulated HTTP responses. CI runs this separately so app development only requires Node. Both PHP and TypeScript read the [catalog acceptance cases](../tests/fixtures/catalog-limits.json).

Use PascalCase for types, `import type` or inline `type` for type imports, and descriptive names for numbers that express policies or units. The [Nuxt config](../nuxt.config.ts) enforces explicit return paths, override declarations and switch fallthrough checks in addition to strict TypeScript.

## Deployment tests

Run `npm run test:deploy` on macOS or Linux with Bash, Git, curl and the PHP CLI described above. These tests use temporary Git repositories and a local CSV to exercise the first production commit, repeat releases, catalog preservation, stale builds and invalid artifacts. They need no network access or hosting credentials. After `npm run build`, run `node hosting/verify-release.mjs` to check the files that [CI](../.github/workflows/ci.yml) packages. The [Hostinger guide](../hosting/README.md) covers the production environment and live checks.

## Playwright tests

Install the browser engines once after `npm ci` and repeat after upgrading Playwright.

```sh
npx playwright install chromium firefox webkit --only-shell
npm run test:e2e
```

On a Linux machine missing browser libraries, use `npx playwright install --with-deps chromium firefox webkit --only-shell`. The [configuration](../playwright.config.ts) builds the static site, starts a preview at `http://127.0.0.1:4173/` and stops that preview after the run. Leave that port free. `npm run test:browser` runs the Chromium desktop and touch flows only.

Desktop flows run in Chromium, Firefox and WebKit. Chromium also exercises touch, device permissions and fault recovery. All use a fixed clock on 19 December 2026 and the Denver time zone. The forecast tests use the bundled catalog for that date. Camera and compass inputs are synthetic. The browser checks cover all five views, search and keyboard focus, saved favorites, forecast filters, pass previews, calendar downloads, link privacy and recovery from catalog and worker failures. The WebGL recovery case skips when the browser lacks the context-loss extension.

| Task                                                        | Command                                                        |
| ----------------------------------------------------------- | -------------------------------------------------------------- |
| Run one layout                                              | `npm run test:e2e -- --project=mobile` or `--project=chromium` |
| Run one feature                                             | `npm run test:e2e -- --grep "Tonight"`                         |
| Inspect the last report and failure traces                  | `npx playwright show-report`                                   |
| Reuse a fresh build, including after `npm run check`        | `PLAYWRIGHT_SKIP_BUILD=1 npm run test:e2e`                     |
| Test an existing local preview without starting a server    | `TRACKER_URL=http://127.0.0.1:4141/ npm run test:e2e`          |
| Save optional screenshots and stress repeated view switches | `SHOTS=/tmp/noradtrack CYCLES=25 npm run test:e2e`             |

The environment variable examples use a POSIX shell. Use `npm run test:browser` with a `file:///` URL for the offline preview. HTTP-only checks are skipped. Playwright saves screenshots and traces for failures in `test-results/` and writes its HTML report to `playwright-report/`. CI runs all projects against the build from `npm run check`. If a test fails, the workflow uploads the Playwright report for seven days.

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
