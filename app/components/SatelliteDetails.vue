<script setup lang="ts">
  import { satelliteName, timestamp } from "../lib/display";
  import { PhX, PhStar, PhCrosshair, PhArrowRight, PhLink, PhRocketLaunch, PhBinoculars } from "@phosphor-icons/vue";
  import { useTracker } from "../stores/tracker";
  import { compass, illumination, sunAt } from "../lib/orbit";
  const s = useTracker();
  const note = ref("");
  async function share() {
    if (location.protocol === "file:") {
      note.value = "Sharing is available on the hosted site.";
      return;
    }
    const url = new URL(location.origin + location.pathname);
    url.searchParams.set("sat", String(s.selected));
    url.searchParams.set("view", s.mode);
    if (!s.live) url.searchParams.set("at", new Date(s.time).toISOString());
    try {
      await navigator.clipboard.writeText(url.href);
      note.value = "Copied link without observer coordinates.";
    } catch {
      note.value = url.href;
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
      <button @click="share">
        <PhLink />
        Share
      </button>
    </div>
    <p v-if="note">{{ note }}</p>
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
