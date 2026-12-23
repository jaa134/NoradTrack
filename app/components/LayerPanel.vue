<script setup lang="ts">
  import {
    PhArrowRight,
    PhGlobeHemisphereWest,
    PhCirclesThree,
    PhRocketLaunch,
    PhMoonStars,
    PhGauge,
    PhMapTrifold,
    PhBroadcast,
  } from "@phosphor-icons/vue";
  import { useTracker } from "../stores/tracker";

  const s = useTracker();

  const space = computed(() => s.mode === "Globe" || s.mode === "Ride");
  const vibrates = typeof navigator.vibrate === "function";

  function focusFamily() {
    const entry = s.catalogue.find((o) => o.name.startsWith("STARLINK"));

    if (entry) {
      s.group = "starlink";
      s.select(entry.id);
      s.panel = null;
    }
  }
</script>

<template>
  <div class="layer-quick">
    <label
      v-if="s.mode !== 'Ride'"
      class="row"
    >
      {{ s.mode === "Radar" ? "Movement trails" : "Selected satellite path" }}
      <input
        v-model="s.showPath"
        type="checkbox"
      />
    </label>

    <label
      v-else
      class="row"
    >
      Geographic labels
      <input
        v-model="s.rideLabels"
        type="checkbox"
      />
    </label>

    <label
      v-if="space"
      class="row"
    >
      Day and night
      <input
        v-model="s.showSun"
        type="checkbox"
      />
    </label>
  </div>

  <LayerGroup
    v-if="space"
    label="Earth"
    :hint="s.style === 'Earth' ? 'Surface, atmosphere and clouds' : 'Atlas surface and lighting'"
  >
    <template #icon><PhGlobeHemisphereWest /></template>

    <div class="style-options">
      <button
        v-for="skin in ['Earth', 'Atlas'] as const"
        :key="skin"
        :aria-pressed="s.style === skin"
        @click="s.style = skin"
      >
        <img
          :src="'/textures/' + skin.toLowerCase() + '-1024.webp'"
          alt=""
        />
        {{ skin }}
      </button>
    </div>

    <label
      v-if="!s.webgl && s.style === 'Earth' && (s.mode === 'Globe' || s.mode === 'Ride')"
      class="row"
    >
      Illustrative clouds
      <input
        v-model="s.showClouds"
        type="checkbox"
      />
    </label>

    <EarthControls v-if="s.webgl && (s.mode === 'Globe' || s.mode === 'Ride')" />
  </LayerGroup>

  <LayerGroup
    v-if="s.mode === 'Map'"
    label="World map"
    hint="Labels, clusters and twilight"
  >
    <template #icon><PhMapTrifold /></template>

    <label class="row">
      Geographic labels
      <input
        v-model="s.layers.labels"
        type="checkbox"
      />
    </label>

    <label class="row">
      Group nearby markers
      <input
        v-model="s.layers.clusters"
        type="checkbox"
      />
    </label>

    <label class="row">
      Day and night
      <input
        v-model="s.showSun"
        type="checkbox"
      />
    </label>

    <label
      v-if="s.showSun"
      class="row"
    >
      Twilight bands
      <input
        v-model="s.layers.twilight"
        type="checkbox"
      />
    </label>

    <label class="row">
      Horizon footprint
      <input
        v-model="s.footprint"
        type="checkbox"
      />
    </label>

    <small> The dashed ring marks the selected satellite’s geometric horizon. Select a cluster to zoom in. </small>
  </LayerGroup>

  <LayerGroup
    v-if="s.mode === 'Radar'"
    label="Overhead radar"
    :hint="'Viewing threshold · ' + s.minimum + '°'"
  >
    <template #icon><PhBroadcast /></template>

    <label class="row">
      Minimum elevation
      <select v-model.number="s.minimum">
        <option
          v-for="v in [5, 10, 15, 20, 25, 30, 45, 60]"
          :key="v"
          :value="v"
        >
          {{ v }}°
        </option>
      </select>
    </label>

    <small>
      North is up and east is left, as when looking up. The dashed ring is your viewing threshold. Teal marks possible
      sightings, amber marks your selection and blue highlights featured objects and favorites.
    </small>
  </LayerGroup>

  <LayerGroup
    label="Satellites"
    :hint="s.mask.length.toLocaleString() + ' in the current group'"
  >
    <template #icon><PhRocketLaunch /></template>

    <button
      class="row"
      @click="s.panel = 'Explore'"
    >
      Satellite groups
      <PhArrowRight />
    </button>

    <template v-if="s.mode === 'Map' || (s.mode === 'Globe' && s.webgl)">
      <label class="row">
        Trail color
        <select v-model="s.layers.color">
          <option>Sunlight</option>
          <option>Altitude</option>
          <option>Solid</option>
        </select>
      </label>

      <small v-if="s.layers.color === 'Sunlight'">Gold is sunlit. Violet is in Earth’s shadow.</small>
      <small v-if="s.layers.color === 'Altitude'"> Teal below 2,000 km · Blue to 30,000 km · Coral above </small>
    </template>
  </LayerGroup>

  <LayerGroup
    v-if="s.mode === 'Globe' && s.webgl"
    label="Orbital overlays"
    hint="Shadow, plane, motion and coverage"
  >
    <template #icon><PhCirclesThree /></template>

    <label class="row">
      Earth’s shadow
      <input
        v-model="s.layers.shadow"
        type="checkbox"
      />
    </label>

    <small v-if="s.layers.shadow">
      The inner cone is the umbra. The outer edge marks partial sunlight in the penumbra. Shown out to six Earth radii.
    </small>

    <label class="row">
      Inclination and ascending node
      <input
        v-model="s.layers.plane"
        type="checkbox"
      />
    </label>

    <small v-if="s.layers.plane">
      Pink traces the orbital plane. Blue marks the equator. The node is where the satellite crosses north.
    </small>

    <label class="row">
      Velocity vector
      <input
        v-model="s.layers.velocity"
        type="checkbox"
      />
    </label>

    <label class="row">
      Constellation formation
      <input
        v-model="s.layers.formation"
        type="checkbox"
      />
    </label>

    <small v-if="s.layers.formation">
      {{
        s.companions
          ? s.companions + " neighbors sharing a launch code or constellation. Lines show grouping only."
          : "Try a Starlink or GPS satellite to see nearby members."
      }}
    </small>

    <button
      v-if="s.layers.formation && !s.selectedInfo?.name.startsWith('STARLINK')"
      class="row"
      @click="focusFamily"
    >
      Show Starlink formation
      <PhArrowRight />
    </button>

    <label class="row">
      Horizon footprint
      <input
        v-model="s.footprint"
        type="checkbox"
      />
    </label>

    <small v-if="s.footprint">The selected satellite is above the geometric horizon inside the ring.</small>

    <label class="row">
      Orbital shell
      <select v-model="s.shells">
        <option
          v-for="v in ['Off', 'Low', 'GPS', 'Geostationary']"
          :key="v"
        >
          {{ v }}
        </option>
      </select>
    </label>

    <small v-if="s.shells !== 'Off'">
      Reference altitude ·
      {{ s.shells === "Low" ? "550" : s.shells === "GPS" ? "20,200" : "35,786" }} km
    </small>
  </LayerGroup>

  <LayerGroup
    v-if="space || s.mode === 'Sky'"
    label="Environment"
    :hint="s.mode === 'Sky' ? 'Stars and constellation lines' : 'Stars, Moon and cinematic tour'"
  >
    <template #icon><PhMoonStars /></template>

    <label
      v-if="s.mode === 'Sky' || (s.webgl && (s.mode === 'Globe' || s.mode === 'Ride'))"
      class="row"
    >
      Star field
      <input
        v-model="s.showStars"
        type="checkbox"
      />
    </label>

    <label
      v-if="s.mode === 'Sky'"
      class="row"
    >
      Constellation lines
      <input
        v-model="s.showLines"
        type="checkbox"
      />
    </label>

    <template v-if="s.webgl && (s.mode === 'Globe' || s.mode === 'Ride')">
      <button
        class="row"
        @click="s.visitMoon"
      >
        {{ s.moonFocus ? "Return to Earth" : "Visit the Moon" }}
        <PhArrowRight />
      </button>

      <button
        class="row"
        @click="s.startTour"
      >
        Cinematic tour
        <PhArrowRight />
      </button>

      <label
        v-if="s.mode === 'Globe'"
        class="row"
      >
        Moon’s orbit
        <input
          v-model="s.showMoonOrbit"
          type="checkbox"
        />
      </label>
    </template>
  </LayerGroup>

  <LayerGroup
    label="Performance"
    :hint="s.power ? 'Battery saver on' : 'Graphics and battery usage'"
  >
    <template #icon><PhGauge /></template>

    <label class="row">
      Battery saver
      <input
        v-model="s.power"
        type="checkbox"
      />
    </label>

    <small>Uses lighter graphics and fewer orbit updates.</small>

    <label
      v-if="vibrates"
      class="row"
    >
      Touch feedback
      <input
        v-model="s.haptics"
        type="checkbox"
      />
    </label>
  </LayerGroup>
</template>
