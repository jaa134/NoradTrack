<script setup lang="ts">
  import { PhX, PhCrosshair, PhMapPin, PhCheck } from "@phosphor-icons/vue";
  import { ref, onBeforeUnmount } from "vue";
  import { useTracker } from "../stores/tracker";

  const s = useTracker();
  const note = ref("");

  const lat = ref(s.place?.lat.toFixed(4) ?? ""),
    lon = ref(s.place?.lon.toFixed(4) ?? "");

  const elevation = ref(s.place?.elevation?.toString() ?? "");

  function setPlace() {
    const a = Number(lat.value),
      b = Number(lon.value);

    if (!lat.value.trim() || !lon.value.trim() || !Number.isFinite(a + b) || Math.abs(a) > 90 || Math.abs(b) > 180) {
      note.value = "Use latitude from −90 to 90 and longitude from −180 to 180.";
      return;
    }

    const metres = Number(elevation.value);

    if (!Number.isFinite(metres) || metres < -500 || metres > 9000) {
      note.value = "Use an elevation from −500 to 9,000 metres.";
      return;
    }

    s.observe({ lat: a, lon: b, elevation: metres });
  }

  let locationRequest = 0;

  onBeforeUnmount(() => {
    locationRequest++;
  });

  function locate() {
    const request = ++locationRequest;

    if (!navigator.geolocation) {
      note.value = "Device location is unavailable. Pick a point on the map.";
      return;
    }

    note.value = "Locating…";

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (request === locationRequest && s.panel === "Location") {
          const altitude = pos.coords.altitude;

          s.observe({
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
            elevation: altitude != null && altitude >= -500 && altitude <= 9000 ? Math.round(altitude) : 0,
          });
        }
      },
      () => {
        if (request === locationRequest) note.value = "Could not locate you. Try the map or coordinates.";
      },
      { timeout: 12000 },
    );
  }

  function forgetLocation() {
    s.place = null;
    s.panel = null;
  }
</script>

<template>
  <p>Set an observer to see the sky and predict passes. Coordinates stay on this device for this session.</p>

  <button
    class="primary"
    @click="locate"
  >
    <PhCrosshair />
    Use device location
  </button>

  <button
    class="row"
    @click="s.pickLocation"
  >
    Pick on map
    <PhMapPin />
  </button>

  <form @submit.prevent="setPlace">
    <h3>Decimal degrees</h3>

    <div class="pair">
      <label>
        Latitude
        <input
          v-model="lat"
          placeholder="−90 to 90"
          required
          inputmode="text"
        />
      </label>

      <label>
        Longitude
        <input
          v-model="lon"
          placeholder="−180 to 180"
          required
          inputmode="text"
        />
      </label>
    </div>

    <label class="observer-height">
      Elevation in metres · optional
      <input
        v-model="elevation"
        inputmode="text"
        placeholder="0 · Sea level"
      />
    </label>

    <button
      class="row"
      type="submit"
    >
      Set coordinates
      <PhCheck />
    </button>
  </form>

  <p role="status">{{ note }}</p>

  <button
    v-if="s.place"
    class="row"
    @click="forgetLocation"
  >
    Forget this location
    <PhX />
  </button>
</template>
