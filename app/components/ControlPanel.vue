<script setup lang="ts">
  import { satelliteName, timestamp } from "../lib/display";
  import {
    PhX,
    PhStar,
    PhArrowRight,
    PhArrowsOutSimple,
    PhMapPin,
    PhCheck,
    PhMagnifyingGlass,
  } from "@phosphor-icons/vue";
  import { dayMs } from "../lib/catalogPolicy";
  import { useTracker } from "../stores/tracker";
  import credits from "../assets/data/credits.txt?raw";
  import { featured, type Group } from "../lib/orbit";

  defineEmits<{ hideControls: [] }>();

  const s = useTracker();

  const query = ref(""),
    input = ref<HTMLInputElement>(),
    closeButton = ref<HTMLButtonElement>();

  const groups: [Group, string][] = [
    ["all", "All satellites"],
    ["saved", "Favorites"],
    ["stations", "Space stations"],
    ["gps", "GPS constellation"],
    ["starlink", "Starlink"],
    ["none", "Surface only"],
  ];

  const sources = [
    { label: "CelesTrak", url: "https://celestrak.org/NORAD/documentation/gp-data-formats.php" },
    {
      label: "NASA · ISS model",
      url: "https://science.nasa.gov/3d-resources/international-space-station-iss-d-igoal/",
    },
    { label: "NASA · Hubble model", url: "https://science.nasa.gov/resource/hubble-space-telescope-3d-model/" },
    {
      label: "NASA Blue Marble",
      url: "https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography-bathymetry/",
    },
    {
      label: "NASA Worldview · Cloud cover",
      url: "https://worldview.earthdata.nasa.gov/?l=Coastlines_15m%2CMODIS_Aqua_Cloud_Fraction_Day",
    },
    { label: "NASA Black Marble", url: "https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/" },
  ];

  const titles = {
    Explore: "Explore",
    Search: "Find a satellite",
    About: "About NoradTrack",
    Layers: "Layers & settings",
    Location: "Observation point",
    Passes: "Tonight’s sky",
    Details: "Satellite",
  };

  const searchResults = computed(() => {
    const q = query.value.trim().toUpperCase();
    if (!q) return [...new Set([...s.saved, ...featured])].map((id) => s.byID.get(id)).filter((o) => !!o);
    const exact = s.byID.get(Number(q));
    const list = s.catalogue.filter(
      (o) =>
        o.name.toUpperCase().includes(q) ||
        String(o.id).startsWith(q) ||
        o.code.toUpperCase().includes(q) ||
        (o.id === 25544 && "INTERNATIONAL SPACE STATION".includes(q)) ||
        satelliteName(o.id, "").toUpperCase().includes(q),
    );
    return (exact ? [exact, ...list.filter((o) => o.id !== exact.id)] : list).slice(0, 100);
  });

  function choose(id: number) {
    if (!s.mask.some((i) => s.catalogue[i]?.id === id)) s.group = "all";
    s.select(id);
    s.panel = null;
  }

  function applyGroup(g: Group) {
    s.group = g;
    if (!s.mask.some((i) => s.catalogue[i]?.id === s.selected)) s.select(0, false);
    s.panel = null;
  }

  onMounted(() => {
    const target = input.value ?? closeButton.value;
    target?.focus({ preventScroll: true });
  });

  let gesture: { y: number; id: number } | undefined;
  const shift = ref(0);
  const sheet = ref<HTMLElement>();

  watch(shift, (value) => {
    const panel = sheet.value?.closest<HTMLElement>(".drawer");
    if (value) panel?.style.setProperty("--shift", value + "px");
    else panel?.style.removeProperty("--shift");
  });

  function start(e: PointerEvent) {
    if (!e.isPrimary || e.pointerType === "mouse" || (e.target as HTMLElement).closest("button")) return;
    gesture = { id: e.pointerId, y: e.clientY };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function drag(e: PointerEvent) {
    if (gesture?.id === e.pointerId) shift.value = Math.max(0, e.clientY - gesture.y);
  }

  function cancelDrag() {
    shift.value = 0;
    gesture = undefined;
  }

  function release(e: PointerEvent) {
    if (gesture?.id === e.pointerId && shift.value > 66) s.panel = null;
    shift.value = 0;
    gesture = undefined;
  }
</script>

<template>
  <div
    ref="sheet"
    class="drawer-top"
    @pointerdown="start"
    @pointermove="drag"
    @pointercancel="cancelDrag"
    @pointerup="release"
  >
    <h2>{{ titles[s.panel!] }}</h2>

    <button
      ref="closeButton"
      class="icon"
      aria-label="Close panel"
      @click="s.panel = null"
    >
      <PhX />
    </button>
  </div>

  <div class="drawer-body">
    <template v-if="s.panel === 'Search'">
      <div class="field">
        <PhMagnifyingGlass size="18" />

        <input
          ref="input"
          v-model="query"
          type="search"
          placeholder="Name or satellite ID"
          aria-label="Satellite search"
          @keydown.enter.prevent="searchResults[0] && choose(searchResults[0].id)"
        />
      </div>

      <h3>{{ query ? "Matches" : "Favorites and featured satellites" }}</h3>

      <PanelStatus
        v-if="!searchResults.length"
        :message="s.error || (s.isReady ? 'No matching satellites.' : s.progress)"
        :retry="s.error ? 'Retry catalog' : undefined"
        @retry="s.load()"
      />

      <div
        v-for="o in searchResults"
        :key="o.id"
        class="result"
      >
        <button @click="choose(o.id)">
          <strong>{{ satelliteName(o.id, o.name) }}</strong>
          <small>NORAD {{ o.id }} · {{ o.code }}</small>
        </button>

        <button
          class="icon"
          :aria-label="'Favorite ' + satelliteName(o.id, o.name)"
          :aria-pressed="s.saved.includes(o.id)"
          @click="s.toggleSaved(o.id)"
        >
          <PhStar :weight="s.saved.includes(o.id) ? 'fill' : 'regular'" />
        </button>
      </div>

      <p v-if="searchResults.length === 100">Showing the first 100 matches. Refine your search for more.</p>
    </template>
    <template v-else-if="s.panel === 'Explore'">
      <p>Choose a group to display. Search always covers the full catalog.</p>

      <button
        v-for="[key, label] in groups"
        :key="key"
        class="row group-choice"
        :aria-pressed="key === s.group"
        @click="applyGroup(key)"
      >
        {{ label }}
        <PhCheck v-if="s.group === key" />
      </button>

      <button
        class="primary"
        @click="s.panel = 'Search'"
      >
        Browse satellites
        <PhArrowRight />
      </button>
    </template>
    <template v-else-if="s.panel === 'Details' && s.selectedInfo">
      <SatelliteDetails />
    </template>
    <template v-else-if="s.panel === 'Layers'">
      <LayerPanel />
      <button
        class="row hide-controls"
        @click="$emit('hideControls')"
      >
        Hide controls
        <PhArrowsOutSimple />
      </button>
    </template>
    <template v-else-if="s.panel === 'Location'">
      <ObserverPanel />
    </template>
    <template v-else-if="s.panel === 'Passes'">
      <template v-if="!s.place">
        <p>Choose where you’ll be watching from to see pass times and where to look.</p>

        <button
          class="primary"
          @click="s.panel = 'Location'"
        >
          <PhMapPin />
          Choose a location
        </button>
      </template>
      <TonightPanel v-else />
    </template>
    <template v-else-if="s.panel === 'About'">
      <KeyboardShortcuts />
      <h3>Satellite positions</h3>
      <p>
        Positions are estimated using satellite.js and the CelesTrak active catalog. Live follows your device clock.
        Accuracy decreases farther from each orbit’s epoch.
      </p>

      <p
        v-if="s.stale"
        class="warning"
      >
        Orbit data is {{ Math.floor((s.now - s.epoch) / dayMs) }} days old. Positions and pass times may be inaccurate.
      </p>

      <p
        v-if="s.cached"
        class="warning"
      >
        Showing the last saved orbits. The next update will retry automatically.
      </p>

      <p v-if="s.checkedAt">Last successful catalog check<br />{{ timestamp(s.checkedAt) }}</p>
      <p v-if="s.epoch">
        Median orbit epoch
        <br />
        {{ timestamp(s.epoch) }}
      </p>
      <p>
        Sky uses calculated bearings, elevations and catalog stars. The sky backdrop, auroras and lightning are
        illustrative. NASA daily clouds use a dated Aqua MODIS composite with simulated depth and detail. The center of
        the rings in Chart is directly overhead.
      </p>
      <p>
        Chase adapts the ISS model from NASA Johnson Space Center’s Integrated Graphics, Operations, and Analysis
        Laboratory and Hubble from NASA Visualization Technology Applications and Development. Other models represent a
        mission or spacecraft family. Generic appears when we don’t have a matching design. Spacecraft size and
        orientation are simulated.
      </p>
      <p>
        Moon imagery by NASA’s Scientific Visualization Studio, Ernie Wright, LRO / LROC. Lunar position and phase by
        Astronomy Engine. Stars and constellations adapted from D3-Celestial.
      </p>
      <details>
        <summary>Astronomy data credits</summary>
        <pre style="white-space: pre-wrap; overflow-wrap: anywhere; font-size: 11px">{{ credits }}</pre>
      </details>
      <p>
        Earth imagery uses NASA Blue Marble Next Generation and the GEBCO elevation map. Optional cloud observations
        come from NASA GIBS. Atlas uses local country outlines. Night lights by Joshua Stevens, NASA Earth Observatory,
        with Suomi NPP VIIRS data from Miguel Román, NASA GSFC.
      </p>

      <a
        v-for="source in sources"
        :key="source.url"
        class="row"
        :href="source.url"
        target="_blank"
        rel="noopener"
      >
        {{ source.label }}
        <PhArrowRight />
      </a>
    </template>
  </div>
</template>
