<script setup lang="ts">
  import { satelliteName } from "../lib/display";
  import * as T from "three";
  import { OrbitControls } from "three/addons/controls/OrbitControls.js";
  import { createViewpoint } from "../rendering/viewpoint";
  import { frameScheduler } from "../rendering/frameScheduler";
  import { observeContext, disposeScene } from "../rendering/sceneLifecycle";
  import { useSpaceCamera } from "../composables/useSpaceCamera";
  import { frameBudget } from "../rendering/frameBudget";
  import { canvasGlobe } from "../rendering/canvasGlobe";
  import { auroraPhase, polarPose } from "../rendering/aurora";
  import { earthTextures } from "../rendering/earthTextures";
  import { terrainBudget } from "../rendering/terrain/grid";
  import { desktopGlobeDetail } from "../rendering/terrain/projection";
  import { observationDay } from "../rendering/cloudData";
  import { pointLayer } from "../rendering/pointLayer";
  import type { createRideLabels } from "../rendering/rideLabels";
  import { bindSceneInput } from "../rendering/sceneInput";
  import { noInsets, sameInsets, sceneInsets } from "../rendering/viewport";
  import { makeLayers } from "../rendering/orbitLayers";
  import { modelFor, modelQuality } from "../rendering/chase/catalog";
  import { createChaseRenderer } from "../rendering/chase/renderer";
  import { makeSpace } from "../rendering/space";
  import { moonAt } from "../lib/sky";
  import { globeFov, globePose, type Lens, type SpacecraftPose } from "../rendering/camera";
  import {
    PhArrowCounterClockwise,
    PhNavigationArrow,
    PhGlobeHemisphereWest,
    PhRocketLaunch,
  } from "@phosphor-icons/vue";
  import { normal, sunAt } from "../lib/orbit";
  import { useTracker } from "../stores/tracker";

  const secondsPerDay = 86_400;
  const cloudCycleSeconds = 10 * secondsPerDay;
  const maxDetailSpeed = 60;
  const closeViewRadius = 1.8;

  const pauseLabel = `Local imagery pauses above ${maxDetailSpeed}×.`;

  const s = useTracker();
  const props = defineProps<{ clean: boolean }>();
  const labelHost = ref<HTMLElement>();
  const showLabels = computed(() => s.mode === "Ride" && s.rideLabels && !props.clean && !!s.detail);

  const surface = ref<HTMLCanvasElement>(),
    tag = ref<HTMLElement>(),
    observer = ref<HTMLElement>();

  const lenses = [
    ["Chase", PhRocketLaunch],
    ["Ahead", PhNavigationArrow],
    ["Down", PhGlobeHemisphereWest],
  ] as const;

  const supported = ref(true);
  const lunar = computed(() => moonAt(s.time));
  const spacecraftModel = computed(() => modelFor(s.selected, s.selectedInfo?.name || ""));

  const nodeTag = ref<HTMLElement>();
  const moonTag = ref<HTMLElement>();
  const aim = ref({ yaw: 0, pitch: 0 });
  const chaseZoom = ref(1);

  const cameraHint = computed(() => {
    if (s.lens !== "Chase") return aim.value.pitch || aim.value.yaw ? "Free look" : "Drag to look around";
    const scale = chaseZoom.value === 1 ? "Pinch or scroll" : chaseZoom.value.toFixed(1) + "×";
    return spacecraftModel.value + " · " + scale;
  });

  function recenter() {
    chaseZoom.value = 1;
    aim.value = { yaw: 0, pitch: 0 };
  }

  function setLens(lens: Lens) {
    s.lens = lens;
    recenter();
  }

  function coordinate(deg: number, axis: string) {
    return Math.abs(deg).toFixed(1) + "° " + (deg < 0 ? axis[1] : axis[0]);
  }

  let cleanup = () => {};

  onMounted(() => {
    const canvas = surface.value!;
    const context = canvas.getContext("webgl2", { alpha: true, antialias: true, powerPreference: "low-power" });
    const renderer = context ? new T.WebGLRenderer({ canvas, context, alpha: true, antialias: true }) : null;
    const software = renderer ? null : canvasGlobe(canvas, s);
    s.webgl = supported.value = !!renderer;
    if (!renderer && s.lens === "Chase") s.lens = "Ahead";

    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const scene = new T.Scene(),
      camera = new T.PerspectiveCamera(globeFov, 1, 0.002, 1800);
    const controls = new OrbitControls(camera, canvas);
    controls.enablePan = false;
    controls.minDistance = 1.032;
    controls.maxDistance = 780;

    const compact = matchMedia("(width < 760px), (pointer: coarse)");
    const scale = compact.matches ? 1024 : 2048;
    const light = () => s.lightGraphics;
    const high = () => s.earthFX.quality === "High" || (!compact.matches && !light());

    let effectTimer = 0;
    let detailTimer = 0;
    let terrainStarted = false;
    let moving = false;
    let quality = 1;

    const budgetFor = frameBudget();
    const recovery = observeContext(canvas, s);

    function interact() {
      moving = true;
      clearTimeout(detailTimer);

      detailTimer = window.setTimeout(() => {
        moving = false;
        request();
      }, 220);
    }

    const ratio = () =>
      Math.min(devicePixelRatio, light() ? 1 : s.earthFX.quality === "High" ? 2 : 1.5) *
      (s.earthFX.quality === "Auto" ? quality : 1);

    const { request, dispose } = frameScheduler(render);
    const assets = earthTextures(s, renderer, request, scale, light, high);
    const { maps, earth, terrain, moonMap, resetTextures, upgrade, weather } = assets;
    const { uniforms } = earth;
    scene.add(earth.globe);

    const sunlight = uniforms.sunDirection.value;
    let chase: ReturnType<typeof createChaseRenderer> | undefined;
    const spaceScene = renderer ? makeSpace(scene, moonMap, s) : null;

    const cloud = pointLayer(scene, s);
    const layers = makeLayers(scene, s);

    const a = new T.Vector3(),
      b = new T.Vector3(),
      c = new T.Vector3(),
      tmp = new T.Vector3();

    const geoPosition = new T.Vector3();
    const navigation = useSpaceCamera(s, { camera, controls, geoPosition, reduced, request, upgrade, interact });
    const renderSize = new T.Vector2();
    let width = 0;
    let height = 0;

    const { flightPose, lunarPose, tour } = createViewpoint({
      s,
      camera,
      aim,
      lunar,
      reduced,
      geoPosition,
      canTour: !!spaceScene,
    });

    const container = canvas.parentElement!;
    let insets = noInsets;

    function measureViewport() {
      const nextWidth = canvas.clientWidth;
      const nextHeight = canvas.clientHeight;
      const next = sceneInsets(container);

      if (nextWidth === width && nextHeight === height && sameInsets(next, insets)) return;

      insets = next;
      width = nextWidth;
      height = nextHeight;
      if (width && height) navigation.resize(width, height, insets);
    }

    // Resizing clears the canvas. Only do it in a frame that will draw Earth,
    // never in a ResizeObserver callback that can run after the draw.
    function syncDrawingBuffer() {
      if (!renderer) {
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        return;
      }

      renderer.getSize(renderSize);
      const pixelRatio = ratio();

      if (renderSize.x !== width || renderSize.y !== height || renderer.getPixelRatio() !== pixelRatio) {
        renderer.setDrawingBufferSize(width, height, pixelRatio);
      }
    }

    let rideLabels: ReturnType<typeof createRideLabels> | undefined;

    async function loadLabels(host: HTMLElement | undefined) {
      rideLabels?.dispose();
      rideLabels = undefined;
      if (!host) return;

      try {
        const { createRideLabels } = await import("../rendering/rideLabels");
        if (labelHost.value !== host) return;
        rideLabels = createRideLabels(host, request);
        request();
      } catch {
        // A missing place atlas should never interrupt the camera.
      }
    }

    let blocked = false;

    function project(pos: T.Vector3) {
      b.subVectors(pos, camera.position);
      const t = T.MathUtils.clamp(-b.dot(camera.position) / b.lengthSq(), 0, 1);
      blocked = c.copy(camera.position).addScaledVector(b, t).lengthSq() < 0.99999;
      if (blocked) return false;
      tmp.copy(pos).project(camera);
      return Math.abs(tmp.x) < 1 && Math.abs(tmp.y) < 1 && Math.abs(tmp.z) < 1;
    }

    function label(el: HTMLElement, pos: T.Vector3 | null) {
      el.hidden = !(pos && !navigation.isRide && !s.polarFocus && project(pos));
      if (el.hidden) return;
      el.style.left = (1 + tmp.x) * 50 + "%";
      el.style.top = (1 - tmp.y) * 50 + "%";
      el.classList.toggle("flip", tmp.x > 0.32);
    }

    function updateTerrain(now: number, planet: boolean, navigating: boolean, focalLength: number) {
      const radius = camera.position.length();
      const singleGrid = s.mode === "Globe" && !s.cinematic && !s.polarFocus;
      const atlas = s.style === "Atlas" && !!uniforms.atlas.value.image;
      const desktopGlobe = singleGrid && !compact.matches && (planet || atlas);
      const detail = desktopGlobe ? desktopGlobeDetail(radius, focalLength) : "base";
      const inTileRange = s.mode === "Ride" || radius < closeViewRadius || detail === "tiles";

      terrain.setSource(s.style);
      if (inTileRange || detail === "global") upgrade();
      assets.updateFades(now, reduced.matches);

      const fast = Math.abs(s.rate) > maxDetailSpeed;

      // Keep the current tiles in place while the camera is moving.
      if (navigating) {
        terrain.updateFades(now, reduced.matches);
        if (fast) s.detailLabel = pauseLabel;
        return;
      }

      const localDetail = atlas || (planet && s.earthFX.terrain);
      const enabled = inTileRange && localDetail && !!renderer && !light() && !fast;
      const budget = terrainBudget(width, compact.matches, high());

      // Draw the base map before allocating tile storage. Compiling the
      // first frame can otherwise consume the entire camera settle interval.
      if (enabled && !terrainStarted) {
        terrainStarted = true;
        request();
        return;
      }

      const status = terrain.update(camera, {
        budget: enabled ? budget : 0,
        // Compact Atlas favors continuous border coverage over mixing levels.
        singleGrid: singleGrid || (atlas && !high()),
        viewportHeight: canvas.height,
        reducedMotion: reduced.matches,
        now,
      });

      s.detailLabel = fast ? pauseLabel : status;
    }

    function updateEffectClocks() {
      // Interpolate between tracker updates, including during reverse playback.
      const elapsedMs = T.MathUtils.clamp(Date.now() - s.now, 0, 120);
      const seconds = reduced.matches ? 0 : (s.time + elapsedMs * s.rate) / 1000;

      uniforms.drift.value = (seconds % cloudCycleSeconds) / cloudCycleSeconds;
      uniforms.stormTime.value = seconds % secondsPerDay;
      uniforms.auroraPhase.value = auroraPhase(seconds);
    }

    function scheduleEffectFrame() {
      if (!renderer || effectTimer || document.hidden || reduced.matches || !s.rate || s.power) return;

      const animateAurora = s.earthFX.aurora && (!light() || s.polarFocus);
      const animateLightning = s.showClouds && uniforms.storms.value;
      if (!animateAurora && !animateLightning) return;

      const intervalMs = high() || (s.polarFocus && !light()) ? 70 : 115;

      effectTimer = window.setTimeout(() => {
        effectTimer = 0;
        request();
      }, intervalMs);
    }

    function updateEarthEffects(planet: boolean, simplify: boolean, focalLength: number) {
      const effects = s.earthFX;
      const volume = planet && !simplify && s.showClouds && !light() && effects.volume;

      earth.clouds.visible = volume;
      earth.haze.visible = planet && effects.atmosphere;
      earth.aurora.visible = planet && effects.aurora;

      uniforms.lighting.value = +s.showSun;
      uniforms.technical.value = +(s.style === "Atlas" && !!uniforms.atlas.value.image);
      uniforms.atmosphere.value = +effects.atmosphere;
      uniforms.relief.value = +(effects.terrain && planet && !simplify && !!uniforms.heightMap.value.image);

      uniforms.volume.value = +volume;
      uniforms.steps.value = high() && quality > 0.9 ? 9 : 5;
      uniforms.storms.value = +(effects.lightning && !reduced.matches && s.showSun && Math.abs(s.rate) <= 1);

      // Convert one drawing-buffer pixel to a world-space width at unit depth.
      uniforms.stormPixelWidth.value = 1 / focalLength;

      const cloudFade = T.MathUtils.smoothstep(2.3 - camera.position.length(), 0, 1.22);
      uniforms.cloudAmount.value = s.showClouds && s.style === "Earth" ? T.MathUtils.lerp(0.68, 0.98, cloudFade) : 0;

      updateEffectClocks();
      if (planet) scheduleEffectFrame();
    }

    function cameraPose(showMoon: boolean, flight: boolean) {
      if (showMoon) return lunarPose();
      if (flight) return flightPose();
      if (s.polarFocus) return polarPose(sunlight);
      return globePose(geoPosition);
    }

    function drawSpacecraft(renderer: T.WebGLRenderer, spacecraft: SpacecraftPose | undefined) {
      // Globe sessions that never enter Chase need no second scene or shadow camera.
      if (!spacecraft && !chase) return;
      chase ??= createChaseRenderer(uniforms, request);

      const level = light() ? "Light" : s.earthFX.quality;
      const quality = modelQuality(level, compact.matches, renderer.capabilities.maxTextureSize);

      chase.render(renderer, camera, navigation.transitioning ? undefined : spacecraft, {
        kind: spacecraftModel.value,
        quality,
        zoom: s.cinematic ? 1 : chaseZoom.value,
        entering: navigation.transitioning && !!spacecraft,
        reduced: reduced.matches,
      });
    }

    function render() {
      if (!width || !height || recovery.lost) return;

      const covered = compact.matches && s.panel && s.panel !== "Layers";
      if (covered && !navigation.transitioning && s.data) return;

      const now = performance.now();

      if (s.mode === "Ride" && s.data?.id === s.selected && !s.detail) {
        s.mode = "Globe";
        s.notice = "No orbital position available for this time. Returned to Globe.";
      }

      const flight = s.mode === "Ride";
      const showMoon = !!renderer && s.moonFocus && !flight;
      sunlight.fromArray(sunAt(s.time));

      const touring = s.cinematic;
      const pose = touring ? tour(now, navigation.tourStart) : cameraPose(showMoon, flight);
      navigation.apply(pose, now, flight, showMoon);

      const flying = flight && !!s.rate && !s.power && !!s.detail && !!renderer;
      if ((touring || flying) && !reduced.matches && !document.hidden) request();

      const navigating = moving || navigation.transitioning;
      const adapting = s.earthFX.quality === "Auto" && !light();
      quality = budgetFor(now, adapting && (navigating || (!!s.rate && flight && !reduced.matches) || touring));
      syncDrawingBuffer();

      const planet = s.style === "Earth" && !showMoon;
      const simplify = adapting && (navigating || quality < 0.85);

      const focalLength = canvas.height * camera.projectionMatrix.elements[5]! * 0.5;
      updateTerrain(now, planet, navigating, focalLength);
      updateEarthEffects(planet, simplify, focalLength);
      if (spaceScene?.update(camera, sunlight, now, reduced.matches)) request();

      if (moonTag.value) {
        const moon = spaceScene && s.showMoonOrbit && !showMoon && !touring ? spaceScene.moon.position : null;
        label(moonTag.value, moon);
      }

      const showOrbits = !flight && !touring && !showMoon && !s.polarFocus;
      layers.update(showOrbits, sunlight);
      cloud.render(width, renderer?.getPixelRatio() ?? 1, showOrbits);

      if (renderer) {
        renderer.render(scene, camera);
        drawSpacecraft(renderer, pose?.spacecraft);
      } else software!.render(camera, maps);

      if (labelHost.value && rideLabels) {
        if (labelHost.value.hidden !== navigation.transitioning) labelHost.value.hidden = navigation.transitioning;

        if (!navigation.transitioning) {
          const zoom = s.lens === "Chase" ? chaseZoom.value : 0;
          rideLabels.draw(camera, width, height, zoom);
        }
      }

      label(nodeTag.value!, renderer ? layers.node() : null);
      label(tag.value!, s.detail ? a.fromArray(s.detail.p) : null);

      if (s.mode === "Globe") {
        const behind = blocked;

        s.focusHint =
          s.detail && !showMoon && !touring && tag.value!.hidden ? (behind ? "Behind Earth" : "Out of view") : "";
      }

      label(observer.value!, s.place ? a.fromArray(normal(s.place)).multiplyScalar(1.002) : null);
    }

    function positions() {
      navigation.focus();
      cloud.positions();
      layers.formation();
      request();
    }

    function refreshQuality() {
      resetTextures();
      request();
    }

    function viewportChanged() {
      if (s.earthFX.quality === "Auto") refreshQuality();
      else request();
    }

    compact.addEventListener("change", viewportChanged);
    const ro = new ResizeObserver(measureViewport);
    ro.observe(canvas);
    ro.observe(container);
    measureViewport();
    positions();

    const effects = [
      watch(labelHost, loadLabels, { immediate: true }),
      watch(() => s.panel, request),
      watch([() => s.style, () => s.showClouds, () => s.showSun, () => s.earthFX.terrain], assets.loadBase),
      watch(() => s.data, positions),

      watch(() => s.layers.formation, layers.formation),
      watch(() => s.layers, request, { deep: true }),

      watch([() => s.power, () => s.earthFX.quality], refreshQuality),

      watch(
        () => s.time,
        () => {
          if (!s.power && s.rate && !reduced.matches && s.mode === "Globe" && renderer && s.mask.length) request();
        },
      ),

      watch(() => s.earthFX, request, { deep: true }),
      watch(() => (s.observedClouds && s.showClouds && s.style === "Earth" ? observationDay(s.now) : null), weather, {
        immediate: true,
      }),

      watch(
        () => s.mask,
        (v) => {
          cloud.filter(v);
          request();
        },
      ),

      watch(
        [
          () => s.style,
          () => s.mode,
          () => s.place,
          () => s.path,
          () => s.showPath,
          () => s.showSun,
          () => s.showClouds,
          () => s.showStars,
          () => s.showMoonOrbit,
          () => s.footprint,
          () => s.shells,
          () => s.lens,
          aim,
          chaseZoom,
        ],
        request,
      ),

      watch(() => s.selected, recenter),
    ];

    const detachInput = bindSceneInput(canvas, s, {
      aim,
      zoom: chaseZoom,
      recenter,
      ride: () => navigation.isRide,
      project: (point) => (project(point) ? tmp : null),
      canPick: () => !props.clean && !navigation.transitioning,
      pickSurface(x, y) {
        rideLabels?.pick(camera, x, y, width, height);
        request();
      },
    });

    cleanup = () => {
      rideLabels?.dispose();
      detachInput();
      dispose();
      recovery.dispose();
      effects.forEach((stop) => stop());
      compact.removeEventListener("change", viewportChanged);
      ro.disconnect();
      navigation.dispose();
      clearTimeout(effectTimer);
      clearTimeout(detailTimer);
      chase?.dispose();
      assets.dispose();
      disposeScene(scene, renderer);
    };
  });

  onBeforeUnmount(() => cleanup());
</script>

<template>
  <canvas
    ref="surface"
    class="surface"
    :tabindex="s.mode === 'Ride' ? 0 : undefined"
    :aria-label="
      s.mode === 'Ride'
        ? 'Simulated satellite view. Drag or use arrows to look around. In Chase, pinch, scroll or use plus and minus to zoom. Press Home to recenter.'
        : 'Earth and satellites. Drag to rotate, pinch to zoom or use search to select an object.'
    "
  />

  <div
    ref="nodeTag"
    hidden
    class="marker node-tag"
  >
    <i />
    <span>Ascending node · {{ s.selectedInfo?.inclination.toFixed(1) }}°</span>
  </div>

  <div
    ref="moonTag"
    hidden
    class="marker lunar-tag"
  >
    <i />
    <span>Moon</span>
  </div>

  <button
    v-if="s.polarFocus && !s.panel"
    class="lunar-info glass"
    @click="s.polarFocus = false"
  >
    <strong>Polar lights · Simulation</strong>
    <small>Back to Earth</small>
  </button>

  <button
    v-if="s.moonFocus && !s.panel && s.mode === 'Globe'"
    class="lunar-info glass"
    @click="s.moonFocus = false"
  >
    <strong>{{ lunar.name }} · {{ Math.round(lunar.lit * 100) }}%</strong>
    <small>{{ Math.round(lunar.pos.length() * 6371).toLocaleString() }} km · Back to Earth</small>
  </button>

  <div
    ref="tag"
    hidden
    class="marker tracked"
  >
    <i />
    <span>{{ satelliteName(s.selected, s.selectedInfo?.name) }}</span>
  </div>

  <div
    ref="observer"
    hidden
    class="marker observer"
  >
    <i />
    <span>Observer</span>
  </div>

  <div
    v-if="showLabels"
    ref="labelHost"
    class="ride-labels"
  />

  <template v-if="s.mode === 'Ride'">
    <div
      class="ride-controls glass"
      role="group"
      aria-label="Satellite camera"
    >
      <template
        v-for="[name, icon] in lenses"
        :key="name"
      >
        <button
          v-if="supported || name !== 'Chase'"
          :aria-pressed="s.lens === name"
          @click="setLens(name)"
        >
          <component
            :is="icon"
            :size="17"
          />
          {{ name }}
        </button>
      </template>
    </div>

    <div
      v-if="s.detail"
      class="ride-meta glass"
    >
      <span>{{ coordinate(s.detail.lat, "NS") }} &nbsp; {{ coordinate(s.detail.lon, "EW") }}</span>
      <small>{{ cameraHint }}</small>

      <button
        v-if="aim.pitch || aim.yaw || chaseZoom !== 1"
        class="icon"
        aria-label="Recenter camera"
        @click="recenter"
      >
        <PhArrowCounterClockwise />
      </button>
    </div>
  </template>
</template>
