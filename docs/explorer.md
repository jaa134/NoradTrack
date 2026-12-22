# Explorer guide

## Navigation and shortcuts

- Globe opens with the selected satellite in view. The blue dots are satellites. Drag to orbit Earth, pinch or scroll to zoom, and select a dot to view its details. Tap × beside the star on the tracking card to clear the selection. Clearing it in Ride returns you to Globe. Your favorites stay saved. When a selected object moves behind Earth or outside the view, use the crosshair on its card to center it. Search by name, object ID or NORAD ID. ISS, Tiangong and Hubble also appear under their common names. The details panel includes the catalog name. Press / for search and Escape to close a panel.
- Switch between Globe, Map, Ride, Sky and Radar. Globe and Ride share a camera transition that respects the device’s reduced-motion preference. Switching views keeps the selected satellite and time.
- Bookmark the current address to reopen the same view and satellite. Back and Forward move through changes to either one. Clearing the selection sets `sat=none`, so the tracking card stays closed after a refresh.
- On desktop, collapse the sidebar for more space and select an object to open its details. On phones, use the bottom bar to change views. The top controls fade while you drag the globe, map or sky and return when you lift your finger. Swipe down on a panel header to close it. Layer settings includes Battery saver and optional Touch feedback on devices that support vibration.
- With panels closed, keys 1–5 switch to Globe, Map, Ride, Sky and Radar in that order. B toggles the sidebar, L opens Layers, T opens Tonight and F opens Finder once a location is set. Space pauses or resumes playback when a control is not focused. Expand the timeline to play a full day in one minute.

## Globe, Map and Ride

- Open Layer settings and expand Earth to switch between Earth and Atlas or adjust lighting, cloud cover and terrain. Use Orbital overlays for the footprint and orbital plane. Environment includes the Moon and cinematic tour. Performance includes Battery saver. Save satellites with the star and choose Favorites from All satellites to plot a custom group.
- In Globe, the selected satellite’s past orbit fades behind it. The path ahead stays bright, even when paused. Use Layers to color the track by sunlight or altitude and to inspect Earth’s shadow, the orbital plane, ascending node, inclination and direction of travel. The formation view groups nearby objects by launch or known constellation within the current filter. These are illustrative groupings. The velocity arrow shows direction and the shadow overlay is shortened for display.
- In Map, choose Dark, Light or Satellite. Dark and Light redraw borders at each zoom level. Satellite uses the same detailed surface imagery as Globe when you zoom in. Battery saver, Light graphics and browser data saving in Auto keep the global satellite image.
- Open Layers to adjust geographic labels, show twilight bands or group nearby markers. The map places the selected satellite and observer labels first. Tap a numbered cluster to zoom in. Clusters fade into individual dots as you approach. The ground track follows the selection. A dashed footprint shows its geometric horizon. Map and Globe share a geographic center when switching views.
- In Ride, look Ahead along the orbit or Down toward Earth. Drag or focus the view and use the arrow keys to look around. Press Home or choose the recenter control to reset the camera. Chase uses WebGL 2 and shows enlarged illustrative models for the ISS, Hubble, GPS and Starlink. Other objects use a generic spacecraft. On devices without WebGL 2, a software renderer supports Globe, Ahead and Down. All camera angles are simulated from orbital motion. Vehicle attitude and camera telemetry are unavailable.
- Open Layer settings from Globe to visit the Moon, zoom out to its orbit, see the selected satellite’s horizon footprint or display a reference shell. The shells use spherical altitudes of 550 km, 20,200 km and 35,786 km. The footprint assumes a spherical Earth and an unobstructed view to the geometric horizon. It does not account for antenna patterns or terrain.
- Start the cinematic tour in Layer settings. The one-minute loop visits Earth, the selected spacecraft, its forward view and the Moon. Escape or the corner button exits. Reduced motion uses discrete shots. Three-dimensional layers and tours require WebGL 2.

## Time and sharing

- Times use the device’s time zone and a 24-hour clock, even when you select a distant observation point. Pause time, drag the timeline or choose a positive or negative rate. Select the clock to see today and the next seven dates. Selecting a date uses the current local time of day on that date. Press Escape or tap outside the timeline to collapse it. Go live resynchronizes with the device clock.
- Open a satellite’s details and choose **Share** to open your device’s sharing menu. If the menu is unavailable, NoradTrack copies the link or displays it for you to copy. Canceling the menu leaves your clipboard untouched.
- Pausing or moving the timeline updates the current address without adding a history entry. The timestamp stays fixed during playback. Pause again to bookmark a later moment, or choose **Go live** to remove the timestamp.
- Links include the selected satellite and view. Paused or simulated links include the chosen instant. Observer coordinates stay private. Link previews use the same NoradTrack artwork for every satellite.

## Tonight, Sky and Radar

- Open Tonight and choose an observation point. You can enter an elevation in metres. Location stays in session memory. The main card recommends a sighting. Select a marker on the timeline to change that card. A numbered marker opens a list of sightings close together in time. Preview pauses Sky at the peak. Find opens the live Finder. The calendar button downloads an event with a ten-minute alarm. Import it into a calendar that supports alarms.
- Next 24 hours and 7 days cover the selected, saved and featured objects plus a short list of observation targets. Choose a minimum elevation between 5° and 60° to avoid low passes. The card estimates brightness and explains when a viewing window ends. Disable the visibility filter to inspect other passes.
- In live Sky, when the selected satellite is below the horizon, the tracking card shows its next predicted sighting within 24 hours. Choose Preview to see the peak. If no sighting matches, choose 7 days to check the week for that satellite.
- In Sky, Horizon shows the compass direction and elevation above the horizon. Drag to pan and use the crosshair to resume following. Solid and dashed lines show the past and future path. Chart looks upward with east on the left when north is at the top. Tap the orientation control to turn the chart.
- Replay runs through the selected window in about 15 seconds for typical low orbits. Use the timeline to scrub or jump to Start, Peak or End. A peak that coincides with either endpoint shares its button. Replay pauses at the end. The preview gives a direction, elevation and the reason the viewing window ends. Back to forecasts restores your filters, day and list position. Choose Go live to return to the device clock.
- In Radar, set a location and look at the sky as if facing up. The center is directly overhead and the outer ring is the horizon. North is up and east is left. The amber ring marks the minimum elevation. Select a contact to see its details or follow it in Sky. The scope uses the current satellite group and simulation time. The upcoming pass list uses the planner’s smaller selection of targets and the real clock.

## Earth effects

Use a WebGL 2 browser. In Globe or Ride, open Layer settings and choose Earth as the surface. Auto uses smaller textures and fewer cloud samples on phones and other compact screens. It also respects browser data saving when available. Light uses a flat cloud layer and skips detailed tiles. High allows larger textures and nine cloud samples on any supported screen. Graphics preferences are stored on the device.

- Toggle Atmosphere for blue scattering at the limb, warm twilight and a small apparent solar displacement near the horizon. Dynamic exposure dims stars and the Milky Way near a visible Sun, then restores them gradually.
- Toggle Terrain detail for elevation shading and progressive close-ups. Globe chooses a resolution for the visible area, including its edges. When you zoom, it keeps the previous imagery visible while the new tiles arrive. Zoom in to see finer details, up to a 43,200 × 21,600 mosaic of daytime terrain and night lights. Ride combines close-up terrain with wider tiles to keep distant coastlines and city lights clear. At GPS altitude the global map normally covers the view.
- The hosted site starts with a global map and downloads up to two local images at a time. The renderer holds up to four tiles on compact screens in Auto or nine in High or desktop Auto. Downloads pause above 60×. The single-file preview embeds the images for offline use.
- With sunlight enabled, look toward the Sun’s reflection over open water. The glint breaks into simulated ripples as you move the camera. In Ride → Chase, the spacecraft dims gradually as Earth covers the Sun. Pause or rewind to see it partway through the transition.
- Volumetric clouds sample a drifting layer roughly 2–15 km above the surface. At sunset, high cloud tops can stay sunlit as lower clouds fall into shadow. At night, city lights give passing clouds a warm tint. Cloud height, small-scale detail, lighting and shadows are simulated. The simulated source works locally and is the default.
- Choose NASA daily to request the previous UTC day's global Aqua MODIS cloud fraction from NASA GIBS. The app combines valid day and night observations and estimates missing areas. The date is displayed with the result. The cloud layer follows the real observation day even when you scrub the orbital timeline. It cannot predict visibility for an upcoming pass. The app requests no observer coordinates for this layer. A saved 18 December 2026 composite is available offline or if a download fails. If that file is unavailable, the app falls back to simulated clouds.
- Choose View polar lights to watch simulated auroral curtains from above Earth. Bright patches travel around the magnetic oval, strongest near magnetic midnight. Playback controls the motion, including pause and rewind. This is an illustration, independent of current space weather. Select Back to Earth to leave.
- Turn on Night lightning to see simulated flashes inside dense clouds on Earth's night side. Some flashes briefly light a neighboring cloud. Timing and location follow the playback clock, even when you rewind. Lightning is simulated with either cloud source and requires Clouds and Day and night. Faster playback suspends flashes.

Reduced motion freezes atmospheric animation, disables lightning and uses immediate camera and exposure changes.

## Finder

In Sky, set an observation point, select a satellite and choose Finder. The simulated view works with drag or arrow keys. Home centers the target. Opening Find from Tonight keeps that pass selected. Other markers identify above-horizon favorites and featured satellites.

- **Upcoming** shows the start time, direction and elevation.
- **Approaching** starts five minutes before the predicted window. The arrow points toward the predicted start position.
- **Visible now** tracks the moving object and counts down the remaining time. Visibility is an estimate. Clouds, terrain and local light can still obscure the satellite.
- **Pass complete** appears for 20 seconds after the window closes. Finder then returns to the sky or shows the next opportunity.

Camera and Compass each require an explicit action. Camera switches to the live device clock, requests video only and draws the sky locally over the feed. Closing Finder or hiding the page stops the tracks and orientation listeners. For a phone, use a top-level HTTPS page. Availability depends on browser permissions and device sensors. Manual pointing stays available when access is denied.

Turn on Compass to use the device heading. Finder shows **Low accuracy** when the phone reports a large uncertainty. If the device can only measure motion or tilt, Finder shows elevation guidance and hides direction markers until a bearing is available. If readings are interrupted, **Signal paused** marks the last direction. Tracking resumes automatically when readings return. Turn Compass off to aim manually.

**Finder settings** shows the reported accuracy when available and lets you adjust field of view, stars and constellations. **Advanced alignment** is available when the device can track turns. Any heading correction lasts only for the current Compass session. A device bearing automatically replaces a reference set during relative motion.

Bearings, roll and lens alignment are approximate. The application does not correct for magnetic declination or lens distortion. The Finder overlay is a guide. The illustrated Moon and Sun discs are enlarged for readability.
