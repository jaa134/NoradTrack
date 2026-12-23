# Calculations and limits

## Positions and rendering

The propagation worker parses CelesTrak GP CSV into satellite.js records. The renderer receives a transferred array in Earth-fixed coordinates. The planet radius is 6,371 km. Positions are orbital estimates. Globe and Map interpolate live positions between samples. Ride and Sky request only the selected object. Finder includes additional featured and saved objects. Map draws movement separately from the full set of markers. WebGL resolution adapts during slow camera motion and recovers when movement stops. Battery saver reduces update frequency. Display interpolation does not affect pass calculations.

## Pass predictions

A separate worker searches for passes on demand. It reuses up to 384 results in memory, keyed by object, location, elevation, duration and ten-minute time interval. New requests can interrupt older searches during a single orbit scan. The worker receives orbital records for the requested targets on demand. The [tracking modules](../app/tracking) manage the catalog, forecasts, playback, preferences and Finder devices. See [rendering](../app/rendering) for display code and [orbital calculations](../app/lib) for the underlying models.

Passes default to a minimum elevation of 10°. The search normally samples every 15 seconds. It uses one-second samples near the elevation cutoff and light transitions, then refines crossing times to an interval of 50 milliseconds in the model. Very brief windows can still be missed. The planner uses elevation from the device or manual entry and defaults to sea level. It uses the real device clock and time zone, even for a remote observation point.

Actual timing depends on the age of the orbital data and maneuvers. The automated tests compare a Tiangong pass against Skyfield at two elevations and two historical ISS positions against JPL Horizons reference vectors. These checks quantify agreement between calculations. Real-world visibility varies.

## Catalog updates and storage

When browser storage is available, a validated copy of the public catalog can keep the hosted tracker working if a later catalog request fails. Location and forecasts are excluded from this copy. The app retries failed downloads and distinguishes orbital data older than three days from previews more than three days away. The hosted page itself still requires a connection on first load.

## Visibility and ranking

Tonight checks the current or next period of darkness in the next 24 hours. A candidate must be below 2,000 km, above the chosen elevation, at least partly sunlit and visible from a location where the Sun is at least 6° below the horizon. Shadow checks account for the apparent size of the solar disc. The estimated magnitude uses assumed brightness by type, distance and phase. It has no photometric calibration. Spacecraft orientation, reflections, local obstructions and clouds can change what you see.

For one-day forecasts the worker also checks three recent groups of Starlink catalog entries by launch designator. At least three visible passes with similar directions and elevation and at most 45 seconds between successive peak times qualify as a possible train. Timings and previews use the leading object. This heuristic can miss a train or flag unrelated-looking objects from the same launch. The planner does not use the visual weather layer or historical catalogs.

## Maps and sky imagery

The OpenLayers basemaps use local imagery, simplified borders, approximate country and ocean labels and a selection of cities. Stars and the Moon rotate from a J2000 reference frame to Earth-fixed axes and then into the observer's east, north and up directions. The Moon uses a near-side texture orientation, approximate solar illumination and a sampled geocentric orbital path. The Milky Way is illustrative. The relief and atmospheric effects are visual aids and do not alter orbit or pass calculations.

## Credits

The globe uses the July 2004 [NASA Blue Marble Next Generation mosaic](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography-bathymetry/) and [GEBCO elevation map](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/topography-bathymetry-maps/). The cloud observation layer uses [NASA GIBS](https://nasa-gibs.github.io/gibs-api-docs/access-basics/) Aqua MODIS Cloud Fraction Day and Night, with [the product color table](https://gibs.earthdata.nasa.gov/colormaps/v1.3/MODIS_Cloud_Fraction.xml). Explore the observations in [NASA Worldview](https://worldview.earthdata.nasa.gov/?l=Coastlines_15m%2CMODIS_Aqua_Cloud_Fraction_Day).

The country boundaries and solar calculator are adapted from earlier NoradTrack releases. The original solar utility retains its copyright notice. Confirm the original assets' publication terms before public release. The Map and fallback imagery use the project's country GeoJSON. The WebGL Atlas in Globe and Ride uses [Natural Earth outlines](development.md#atlas-imagery). Night imagery was adapted from [NASA Earth Observatory Black Marble 2016](https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/) by Joshua Stevens with Suomi NPP VIIRS data from Miguel Román, NASA GSFC. The orbital catalog comes from [CelesTrak](https://celestrak.org/NORAD/documentation/gp-data-formats.php).

The aurora follows a simplified magnetic dipole with simulated activity near [magnetic midnight](https://www.swpc.noaa.gov/phenomena/aurora). The [green lower band and higher red glow](https://science.nasa.gov/earth/earth-observatory/auroras-dancing-in-the-night/) illustrate emission at different altitudes. The animation repeats every 12 minutes of simulated time and does not predict aurora visibility.

The lunar surface uses the [NASA Scientific Visualization Studio CGI Moon Kit](https://svs.gsfc.nasa.gov/4720/) by Ernie Wright with LRO / LROC data. Lunar positions and phases use [Astronomy Engine](https://github.com/cosinekitty/astronomy). The local catalog includes 5,044 bright stars, names and constellation lines adapted from [D3-Celestial](https://github.com/ofrohn/d3-celestial). See [the asset credits](../app/assets/data/credits.txt) and About for notices.
