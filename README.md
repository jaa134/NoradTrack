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

Use **Node.js 22.22.0** and npm. With nvm, run `nvm install` in the cloned repository before `npm ci` to use the [pinned version](.nvmrc).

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

```sh
npm run check
npx playwright install chromium firefox webkit --only-shell
npm run test:e2e
```

`npm run check` runs linting, formatting checks, type checks and test coverage, then builds the static site. Install the Playwright browsers once before running the separate browser suite. The [development guide](docs/development.md#project-structure) maps the code and covers individual tests, debugging and deployment checks.

## Deploy

When automatic deployment is enabled, [GitHub Actions](.github/workflows/ci.yml) publishes the tested static site to [`production`](https://github.com/jaa134/NoradTrack/tree/production) after a push to `main` passes CI. Hostinger pulls that branch and CI verifies the live site. A scheduled PHP job refreshes the orbital catalog between releases.

To preview the static site locally, run `npm run build` followed by `npm run preview`.

[Explorer guide](docs/explorer.md) · [Architecture](docs/architecture.md) · [Hosting and releases](hosting/README.md) · [Data and imagery credits](docs/calculations.md#credits) · [Report an issue](https://github.com/jaa134/NoradTrack/issues/new)
