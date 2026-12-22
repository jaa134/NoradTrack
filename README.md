# NoradTrack

[![CI](https://github.com/jaa134/NoradTrack/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/jaa134/NoradTrack/actions/workflows/ci.yml) [![Nuxt 4](docs/images/badges/nuxt.svg)](nuxt.config.ts) [![Vue 3](docs/images/badges/vue.svg)](app/app.vue) [![TypeScript](docs/images/badges/typescript.svg)](tsconfig.json) [![Three.js](docs/images/badges/three.svg)](app/rendering/globe.ts) [![Playwright](docs/images/badges/playwright.svg)](playwright.config.ts)

**Track satellites in real time and find out when to look up.** Follow the International Space Station around Earth, ride along with Hubble, or preview a satellite’s path across your night sky.

[Open NoradTrack](https://noradtrack.jacob-alspaw.com/) · [Plan a sighting](#plan-a-sighting) · [Run locally](#run-locally) · [Development](docs/development.md) · [Deploy](#deploy)

<picture>
  <source media="(max-width: 600px)" srcset="docs/images/explorer-small.webp">
  <img src="docs/images/explorer.webp" alt="NoradTrack follows the ISS over Europe on the globe. The phone preview shows Tiangong passing 60° above the northern horizon.">
</picture>

## Follow a satellite

Search by name or NORAD ID (`25544` for the ISS). Switch views without losing your selection or your place on the timeline. Sky and Radar ask where you’re watching from.

| View  | Try it                                                                                                                                                     |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Globe | [Follow the ISS](https://noradtrack.jacob-alspaw.com/?sat=25544&view=Globe) and drag the timeline to see where it crosses from day into night.             |
| Map   | [Trace Tiangong’s ground track](https://noradtrack.jacob-alspaw.com/?sat=48274&view=Map) to see which countries it passes over.                            |
| Ride  | [Ride along with Hubble](https://noradtrack.jacob-alspaw.com/?sat=20580&view=Ride). Switch from **Ahead** to **Down** for a simulated view of Earth below. |
| Sky   | [Look for Tiangong](https://noradtrack.jacob-alspaw.com/?sat=48274&view=Sky) against the constellations or check for its next visible pass.                |
| Radar | [See what’s overhead](https://noradtrack.jacob-alspaw.com/?sat=25544&view=Radar). The center is directly above you and the outer ring is the horizon.      |

## Plan a sighting

1. **Choose where to watch.** Open **Tonight**. Use your device’s location, pick a point on the map or enter coordinates. If nothing looks promising tonight, try **7 days**.
2. **Learn where to look.** Select **Preview** to pause at the highest point of a pass. If Sky says **Look north · 60° up**, face north and look two-thirds of the way from the horizon to straight overhead.
3. **Catch the pass.** Use the calendar button to download a reminder and import it into your calendar. When it’s time, choose **Find** in Tonight to follow the satellite in the live [Finder](docs/explorer.md#finder).

Times use your device’s time zone. Your observation point stays in memory for this session. [Shared links](docs/explorer.md#time-and-sharing) leave out your coordinates.

## Run locally

Use **Node.js 24** and npm. With nvm, run `nvm install` in the cloned repository before `npm ci` to use the [pinned version](.nvmrc).

```sh
git clone https://github.com/jaa134/NoradTrack.git
cd NoradTrack
npm ci
npm run dev
```

Open the address Nuxt prints in your terminal. The bundled catalog is a snapshot from 19 December 2026. For current predictions, use the [live site](https://noradtrack.jacob-alspaw.com/).

## How it works

[Three.js](app/rendering/globe.ts) renders the globe and [OpenLayers](app/components/MapView.vue) draws the map. Pinia keeps the views in sync. Two [web workers](app/workers) use satellite.js and CelesTrak orbital data to calculate positions and predict passes on your device.

Positions and pass times are estimates. Older orbital data and spacecraft maneuvers can shift a prediction. Clouds, buildings and local terrain can block an otherwise visible pass. See [calculations and limits](docs/calculations.md) for how NoradTrack estimates visibility.

## Development

The full check needs Bash, Git, curl and PHP CLI 8.1 or newer with `ctype`.
Only the deployment tests need PHP to exercise the catalog updater and publisher.

```sh
npx playwright install chromium firefox webkit
npm run check
```

`npm run check` runs all three stages locally without publishing.
You can also run them separately.

| Command               | What it checks                                                  |
| --------------------- | --------------------------------------------------------------- |
| `npm run check:code`  | Lint, formatting, types and unit test coverage                  |
| `npm run test:deploy` | Catalog tools, publishing and live verification with local data |
| `npm run check:site`  | Static build, release files and browser tests                   |

For app work without PHP, use `npm run check:code` and `npm run check:site`. See the [development guide](docs/development.md#deployment-tests) for the catalog requirements.

## Deploy

Run `npm run build` followed by `npm run preview` to inspect the static site locally.

After a push to `main` passes both CI jobs, GitHub Actions publishes the tested static files to [`production`](https://github.com/jaa134/NoradTrack/tree/production).
Hostinger pulls that branch through its Git integration. CI then verifies the [live site](https://noradtrack.jacob-alspaw.com/).

A scheduled PHP job refreshes the orbital catalog between releases.

[CI commands and troubleshooting](docs/ci.md) · [Hosting guide](hosting/README.md) · [GitHub Actions](https://github.com/jaa134/NoradTrack/actions/workflows/ci.yml)

[Explorer guide](docs/explorer.md) · [Architecture](docs/architecture.md) · [Data and imagery credits](docs/calculations.md#credits) · [Report an issue](https://github.com/jaa134/NoradTrack/issues/new)
