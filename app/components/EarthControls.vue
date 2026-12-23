<script setup lang="ts">
  import { PhArrowUpRight, PhGlobeHemisphereWest } from "@phosphor-icons/vue";
  import { useTracker } from "../stores/tracker";

  const s = useTracker();
  const light = computed(() => s.lightGraphics);
  const offline = location.protocol === "file:";
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const reduced = ref(motion.matches);

  const motionChanged = () => {
    reduced.value = motion.matches;
  };

  onMounted(() => motion.addEventListener("change", motionChanged));
  onBeforeUnmount(() => motion.removeEventListener("change", motionChanged));

  function viewAurora() {
    s.changeMode("Globe");
    s.moonFocus = false;
    s.polarFocus = true;
  }
</script>

<template>
  <section class="earth-controls">
    <div class="render-head">
      <PhGlobeHemisphereWest size="19" />
      Earth effects
    </div>

    <div
      class="render-modes"
      role="group"
      aria-label="Earth graphics"
    >
      <button
        v-for="option in ['Light', 'Auto', 'High'] as const"
        :key="option"
        :aria-pressed="s.earthFX.quality === option"
        @click="s.earthFX.quality = option"
      >
        {{ option }}
      </button>
    </div>

    <small>
      {{
        light
          ? "Flat clouds and smaller textures save power."
          : s.earthFX.quality === "High"
            ? "More cloud detail and larger textures."
            : "Balances detail and speed for this screen."
      }}
    </small>

    <label class="row">
      Dynamic exposure
      <input
        v-model="s.earthFX.exposure"
        type="checkbox"
      />
    </label>

    <template v-if="s.style === 'Earth'">
      <label class="row">
        Atmosphere
        <input
          v-model="s.earthFX.atmosphere"
          type="checkbox"
        />
      </label>

      <label class="row">
        Terrain detail
        <input
          v-model="s.earthFX.terrain"
          type="checkbox"
        />
      </label>

      <small v-if="s.earthFX.terrain">
        {{ light ? "Showing relief without extra image downloads." : s.detailLabel || "Zoom in for local imagery." }}
      </small>

      <label class="row">
        Clouds
        <input
          v-model="s.showClouds"
          type="checkbox"
        />
      </label>

      <div
        v-if="s.showClouds"
        class="cloud-options"
      >
        <div
          class="render-modes"
          role="group"
          aria-label="Cloud source"
        >
          <button
            :aria-pressed="!s.observedClouds"
            @click="s.observedClouds = false"
          >
            Simulated
          </button>

          <button
            :aria-pressed="s.observedClouds"
            @click="s.observedClouds = true"
          >
            NASA daily
          </button>
        </div>

        <small
          v-if="s.observedClouds"
          role="status"
        >
          {{ s.weatherLabel || "Loading cloud observations…" }}
        </small>
        <small v-else>
          {{ offline ? "NASA daily uses a saved observation." : "NASA daily fetches global cloud cover from NASA." }}
        </small>

        <label
          v-if="!light"
          class="row"
        >
          Volumetric clouds
          <input
            v-model="s.earthFX.volume"
            type="checkbox"
          />
        </label>

        <label
          v-if="!reduced && s.showSun"
          class="row"
        >
          Night lightning
          <input
            v-model="s.earthFX.lightning"
            type="checkbox"
          />
        </label>
      </div>

      <label class="row">
        Polar auroras
        <input
          v-model="s.earthFX.aurora"
          type="checkbox"
        />
      </label>

      <button
        v-if="s.earthFX.aurora"
        class="polar-link"
        @click="viewAurora"
      >
        View polar lights
        <PhArrowUpRight />
      </button>

      <small>
        Auroras and lightning are simulated.
        {{
          reduced
            ? "Reduced motion is on. Lightning is disabled."
            : s.earthFX.lightning
              ? "Play at 1× or choose Go live to see flashes."
              : ""
        }}
      </small>
    </template>
    <small v-else>Choose Earth above for clouds, atmosphere and terrain.</small>
  </section>
</template>

<style scoped>
  .render-head,
  .polar-link {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--accent);
    font-weight: 600;
  }

  .render-head {
    font-size: 15px;
  }

  .render-modes {
    display: flex;
    gap: 4px;
    padding: 4px;
    background: #030c17;
    border: 1px solid var(--edge);
    border-radius: 12px;
    margin: 10px 0;
  }

  .render-modes button {
    flex: 1;
    padding: 0 5px;
    min-height: 34px;
    font-size: 13px;
  }

  .render-modes button[aria-pressed="true"] {
    color: var(--accent);
    background: #163744;
    font-weight: 600;
  }

  .cloud-options {
    border-radius: 12px;
    background: #112538a8;
    padding: 4px 10px;
    margin-top: 6px;
  }

  .earth-controls small {
    display: block;
    margin: 4px 0 7px;
    line-height: 1.45;
  }

  .polar-link {
    justify-content: space-between;
    width: 100%;
    padding: 0 4px;
  }
</style>
