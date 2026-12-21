<script setup lang="ts">
  import { satelliteName, timestamp } from "../lib/display";
  import { shareSatellite } from "../lib/sharing";
  import {
    PhX,
    PhStar,
    PhCrosshair,
    PhArrowRight,
    PhShareNetwork,
    PhRocketLaunch,
    PhBinoculars,
  } from "@phosphor-icons/vue";
  import { useTracker } from "../stores/tracker";
  import { compass, illumination, sunAt } from "../lib/orbit";

  const s = useTracker();
  const note = ref("");
  const sharing = ref(false);

  async function share() {
    sharing.value = true;
    note.value = "";

    try {
      note.value = await shareSatellite(s.selected, s.selectedInfo?.name, s.mode, s.live ? undefined : s.time);
    } finally {
      sharing.value = false;
    }
  }

  function clearSelection() {
    s.select(0, false);
    s.panel = null;
  }
</script>

<template>
  <template v-if="s.selectedInfo">
    <h1>{{ satelliteName(s.selected, s.selectedInfo.name) }}</h1>

    <small
      v-if="s.selectedInfo.name !== satelliteName(s.selected, s.selectedInfo.name)"
      class="catalog-name"
    >
      {{ s.selected === 25544 ? "International Space Station · " : "" }}{{ s.selectedInfo.name }}
    </small>

    <small>NORAD {{ s.selected }} · {{ s.selectedInfo.code }}</small>

    <div class="pair">
      <button @click="s.toggleSaved(s.selected)">
        <PhStar :weight="s.saved.includes(s.selected) ? 'fill' : 'regular'" />
        {{ s.saved.includes(s.selected) ? "Saved" : "Favorite" }}
      </button>

      <button
        :disabled="sharing"
        @click="share"
      >
        <PhShareNetwork />
        Share
      </button>
    </div>

    <p
      v-if="note"
      role="status"
    >
      {{ note }}
    </p>

    <dl v-if="s.detail">
      <dt>Altitude</dt>
      <dd>{{ s.detail.height.toFixed(1) }} km</dd>
      <dt>Speed</dt>
      <dd>{{ s.detail.speed.toFixed(2) }} km/s</dd>
      <dt>Latitude</dt>
      <dd>{{ s.detail.lat.toFixed(2) }}°</dd>
      <dt>Longitude</dt>
      <dd>{{ s.detail.lon.toFixed(2) }}°</dd>
      <dt>Period</dt>
      <dd>{{ s.selectedInfo.period.toFixed(1) }} min</dd>
      <dt>Inclination</dt>
      <dd>{{ s.selectedInfo.inclination.toFixed(2) }}°</dd>
      <dt>Sunlight</dt>
      <dd>{{ illumination(s.detail.p, sunAt(s.detail.time)) }}</dd>

      <template v-if="s.place">
        <dt>Direction</dt>
        <dd>{{ compass(s.detail.az) }} · {{ s.detail.az.toFixed(1) }}°</dd>
        <dt>Elevation</dt>
        <dd>{{ s.detail.el.toFixed(1) }}°</dd>
        <dt>Distance</dt>
        <dd>{{ Math.round(s.detail.range).toLocaleString() }} km</dd>
      </template>
    </dl>

    <p
      v-if="s.objectStale"
      class="warning"
    >
      Orbit older than three days. Timing may have shifted.
    </p>

    <small>Orbit epoch · {{ timestamp(s.selectedInfo.epoch) }}</small>

    <div
      v-if="s.place"
      class="pair"
    >
      <button @click="s.changeMode('Sky')">
        <PhBinoculars />
        Track in sky
      </button>
      <button @click="s.openFinder()">
        <PhCrosshair />
        Finder
      </button>
    </div>

    <button
      class="primary"
      @click="s.changeMode('Ride')"
    >
      <PhRocketLaunch />
      Ride along
    </button>

    <button
      class="row"
      @click="s.panel = 'Passes'"
    >
      Upcoming passes
      <PhArrowRight />
    </button>

    <button
      class="row"
      @click="clearSelection"
    >
      Clear selection
      <PhX />
    </button>
  </template>
</template>
