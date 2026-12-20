# NoradTrack

Track satellites on a 3D globe or interactive map, ride along an orbit, and plan sightings from the ground. Search by satellite name or NORAD ID, then open **Tonight** to find a pass and see when and where to look.

[Live site](https://noradtrack.jacob-alspaw.com/) · [Explorer guide](docs/explorer.md) · [Development and tests](docs/development.md) · [Calculations and data sources](docs/calculations.md) · [Hosting](hosting/README.md)

![NoradTrack showing the globe and map on desktop, with a pass preview and layer controls on mobile](docs/images/explorer.webp)

## Quick start

Use Node 22.22.0 from `.nvmrc`. If you use nvm, run `nvm use` first. Run all commands from the repository root.

```sh
npm ci
npm run dev
```

Open the local address printed by Nuxt. Try searching for `25544` to follow the International Space Station. Switch between **Globe**, **Map**, **Ride**, **Sky** and **Radar** without losing your selection. To plan a sighting, choose an observation point. Its coordinates stay in memory for the session and are omitted from shared links.

## Development

| Command                 | What it does                                                                |
| ----------------------- | --------------------------------------------------------------------------- |
| `npm run check`         | Check formatting, lint, types and test coverage, then build the site.       |
| `npm test`              | Run the unit and Vue component tests.                                       |
| `npm run test:coverage` | Measure TypeScript coverage and generate an HTML report.                    |
| `npm run test:e2e`      | Run browser flows, accessibility, visual regression and performance checks. |
| `npm run test:catalog`  | Exercise the offline PHP updater with synthetic data.                       |
| `npm run test:deploy`   | Test production releases against a temporary Git repository.                |
| `npm run build`         | Generate the static site in `.output/public/`.                              |
| `npm run preview`       | Serve the latest build locally.                                             |

Before the first browser test, run `npx playwright install chromium firefox webkit --only-shell`. The [development guide](docs/development.md) covers lint fixes, Git hooks, individual tests and debugging failures.

## Project structure

Nuxt, Vue and TypeScript power the app. Pinia coordinates the views. Three.js renders the globe and OpenLayers draws the map. Two web workers use satellite.js to compute positions and passes from CelesTrak orbital records. See the [architecture notes](docs/architecture.md) for the reasoning behind these choices.

| Directory                                              | Contents                                                                          |
| ------------------------------------------------------ | --------------------------------------------------------------------------------- |
| [app/components](app/components)                       | Views, controls and panels                                                        |
| [app/composables](app/composables)                     | Keyboard controls, camera and canvas lifecycles, and forecast display             |
| [app/stores](app/stores), [app/tracking](app/tracking) | Shared state, catalog updates, forecasts, playback, preferences and device access |
| [app/lib](app/lib)                                     | Orbital calculations, sky geometry, visibility and pass planning                  |
| [app/rendering](app/rendering)                         | Cameras, Earth effects, orbit overlays and map rendering                          |
| [app/workers](app/workers)                             | Background calculations and [typed messages](app/types/workers.ts)                |
| [app/assets](app/assets)                               | Styles, bundled reference data and attribution                                    |
| [public](public)                                       | Static textures, icons and the initial orbital catalog                            |
| [tests](tests)                                         | Unit, Vue, PHP and browser checks with shared fixtures                            |
| [hosting](hosting)                                     | Static build preparation, server settings and optional catalog updates            |

## Deployment and accuracy

[GitHub Actions](https://github.com/jaa134/NoradTrack/actions/workflows/ci.yml) checks source pushes and pull requests. Successful releases from `main` publish the verified static site to [`production`](https://github.com/jaa134/NoradTrack/tree/production). Hostinger’s Git integration deploys that branch. See the [Hostinger guide](hosting/README.md) for setup, release controls, recovery and scheduled catalog updates.

Positions and passes are estimates. The bundled catalog is a snapshot from 19 December 2026. Accuracy depends on the age of the orbital records and satellite maneuvers. See [calculation limits](docs/calculations.md) and [imagery and data credits](docs/calculations.md#credits).
