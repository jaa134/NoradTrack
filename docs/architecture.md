# Explorer architecture

NoradTrack runs as a static Nuxt application. The browser owns the observation point, simulated time and rendering. Hostinger serves the generated files and can run one scheduled PHP job to refresh the public CSV. Each visitor computes their own passes, keeping coordinates on the device and avoiding a permanent server process.

## Propagation and catalog replacement

The [catalog feed](../app/tracking/catalog.ts) starts a candidate [propagation worker](../app/workers/propagation.ts) for a changed file. The worker parses orbital records and prepares satellite.js state away from the UI thread. The previous worker remains available until the candidate passes the [catalog checks](../app/lib/catalogPolicy.ts). A failed or superseded candidate is terminated. The page can restore a validated copy from memory or browser storage. [Hosting](../hosting/README.md) describes the matching publication safeguards.

The [worker protocol](../app/types/workers.ts) separates loading, position frames, target lookups, predictions, cancellation and failure. Each frame includes a generation number. Changing the selection, observer or view invalidates older replies. The browser transfers the position and velocity arrays between threads. Sky and Ride usually need a single object, while Globe and Map can request the full catalog. The selected satellite retains a detailed sample for labels, pointing and camera orientation.

## Rendering and input

Pinia stores the shared selection, observation point and view preferences. [Composables](../app/composables) coordinate keyboard focus, device sessions, camera transitions and canvas lifecycles. The [rendering modules](../app/rendering) implement projection, drawing and WebGL resource management. The frame scheduler combines repeated input, data and resize events into one paint and pauses while the document is hidden.

Three.js uses Earth-fixed coordinates in Earth radii. Orbit controls preserve the map center and scale when switching views. Camera poses follow simulation time and respect reduced motion. OpenLayers handles map navigation, while a separate canvas paints the satellite markers. Sky and Radar project observations from the ground. The same sky projection is used for the grid, stars and predicted pass. The [style tokens](../app/assets/css/tokens.css) define panel colors, spacing, type sizes and responsive breakpoints. PostCSS expands custom media queries at build time.

Closing a view cancels pending animation frames and disconnects resize observers. Leaving the globe disposes geometries, materials, texture caches, controls and the WebGL context. An unexpected context loss triggers one remount. Leaving Finder or hiding the page stops video tracks and orientation listeners. [Lifecycle tests](../tests/components/lifecycle.test.ts) and [browser measurements](../tests/quality/performance.spec.ts) cover these responsibilities.

## Forecasts

The [forecast controller](../app/tracking/forecast.ts) requests target records only when Tonight, Radar or Finder needs them. A separate [prediction worker](../app/workers/predict.ts) yields during long searches so cancellation can take effect. Every reply carries a request number. The UI ignores superseded results. The worker reports early passes while recent launch groups are still being checked.

The forecast cache holds up to 384 searches and groups start times into ten-minute intervals. Each lookup filters expired passes and clips the search window to the requested duration. Changing the observer or minimum elevation invalidates cached searches. Forgetting a location clears the observer-dependent cache. Replacing the catalog recreates the forecast worker so it cannot return results from previous elements.

See [calculation limits](calculations.md) for visibility assumptions, orbital accuracy and imagery sources. The [development guide](development.md) lists regression checks.
