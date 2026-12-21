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
  import { polarPose } from "../rendering/atmosphere";
  import { earthTextures } from "../rendering/earthTextures";
  import { observationDay } from "../rendering/cloudData";
  import { pointLayer } from "../rendering/pointLayer";
  import { bindSceneInput } from "../rendering/sceneInput";
  import { makeLayers } from "../rendering/orbitLayers";
  import { makeSpacecraft, modelFor } from "../rendering/spacecraft";
  import { makeSpace } from "../rendering/space";
  import { moonAt } from "../lib/sky";
  import { globePose, type Lens } from "../rendering/camera";
  import {
    PhArrowCounterClockwise,
    PhNavigationArrow,
    PhGlobeHemisphereWest,
    PhRocketLaunch,
  } from "@phosphor-icons/vue";
  import { normal, sunAt } from "../lib/orbit";
  import { useTracker } from "../stores/tracker";

  const s = useTracker();

  const surface = ref<HTMLCanvasElement>(),
    tag = ref<HTMLElement>(),
    observer = ref<HTMLElement>();

  const lenses = [
    ["Ahead", PhNavigationArrow],
    ["Down", PhGlobeHemisphereWest],
    ["Chase", PhRocketLaunch],
  ] as const;

  const supported = ref(true);
  const lunar = computed(() => moonAt(s.time));
  const model = computed(() => modelFor(s.selected, s.selectedInfo?.name || ""));

  const nodeTag = ref<HTMLElement>();
  const moonTag = ref<HTMLElement>();
  const aim = ref({ yaw: 0, pitch: 0 });

  function setLens(value: Lens) {
    s.lens = value;
    aim.value = { yaw: 0, pitch: 0 };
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
      camera = new T.PerspectiveCamera(42, 1, 0.002, 1800);
    const controls = new OrbitControls(camera, canvas);
    controls.enablePan = false;
    controls.minDistance = 1.032;
    controls.maxDistance = 780;
    controls.rotateSpeed = 0.55;

    const compact = innerWidth < 760 || matchMedia("(pointer: coarse)").matches;
    const scale = compact ? 1024 : 2048;
    const light = () => s.lightGraphics;
    const high = () => s.earthFX.quality === "High" || (!compact && !light());

    let effectTimer = 0;
    let detailTimer = 0,
      moving = false,
      quality = 1;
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
    const { maps, earth, terrain, moonMap, u, resetTextures, upgrade, weather } = assets;
    scene.add(earth.globe);

    const keyLight = new T.DirectionalLight(0xfff5e2, 3.3);
    const fillLight = new T.AmbientLight(0xe3efff, 1.2);

    let currentModel = model.value;
    let ship = makeSpacecraft(currentModel);

    function refreshModel() {
      if (model.value === currentModel) return ship;
      scene.remove(ship);
      ship.geometry.dispose();
      ship.material.dispose();
      currentModel = model.value;
      ship = makeSpacecraft(currentModel);
      scene.add(ship);
      return ship;
    }

    const spaceScene = renderer ? makeSpace(scene, moonMap, s) : null;
    scene.add(ship, keyLight, fillLight);
    const cloud = pointLayer(scene, s);
    const layers = makeLayers(scene, s),
      track = layers.path;

    const a = new T.Vector3(),
      b = new T.Vector3(),
      c = new T.Vector3(),
      tmp = new T.Vector3();

    const geoPosition = new T.Vector3();
    const navigation = useSpaceCamera(s, { camera, controls, geoPosition, reduced, request, upgrade, interact });
    let width = 0;

    const { flightPose, lunarPose, tour } = createViewpoint({
      s,
      camera,
      aim,
      refreshModel,
      keyLight,
      lunar,
      reduced,
      geoPosition,
      canTour: !!spaceScene,
    });

    function resize() {
      width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;

      if (renderer) {
        renderer.setPixelRatio(ratio());
        renderer.setSize(width, height, false);
      } else {
        canvas.width = width;
        canvas.height = height;
      }

      navigation.resize(width, height);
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

    function render() {
      if (!width || recovery.lost) return;
      const covered = compact && s.panel && s.panel !== "Layers";
      if (covered && !navigation.transitioning && s.data) return;
      const now = performance.now();

      if (s.mode === "Ride" && s.data?.id === s.selected && !s.detail) {
        s.mode = "Globe";
        s.notice = "No orbital position available for this time. Returned to Globe.";
      }

      const flight = s.mode === "Ride";
      const showMoon = !!renderer && s.moonFocus && !flight;
      const touring = s.cinematic ? tour(now, navigation.tourStart) : null;
      const pose = touring
        ? touring.pose
        : showMoon
          ? lunarPose()
          : flight
            ? flightPose()
            : s.polarFocus
              ? polarPose(new T.Vector3(...sunAt(s.time)))
              : globePose(geoPosition);

      navigation.apply(pose, now, flight, showMoon, touring);
      if (flight && s.rate && !s.power && !reduced.matches && s.detail && renderer && !document.hidden) request();
      if (camera.position.length() < 1.8) upgrade();
      if (touring && !reduced.matches && !document.hidden) request();

      ship.visible = (touring?.chase || (flight && s.lens === "Chase")) && !!pose && !navigation.transitioning;
      if (ship.visible) ship.rotateZ(-0.055);
      const sun = sunAt(s.time);
      keyLight.position.fromArray(sun);

      const navigating = moving || navigation.transitioning;
      const adapting = s.earthFX.quality === "Auto" && !light();
      quality = budgetFor(now, adapting && (navigating || (!!s.rate && flight && !reduced.matches) || !!touring));
      if (renderer && renderer.getPixelRatio() !== ratio()) renderer.setPixelRatio(ratio());

      const simpler = adapting && (navigating || quality < 0.85);
      const planet = s.style === "Earth" && !showMoon;
      const volume = !simpler && planet && s.showClouds && !light() && s.earthFX.volume;

      const fast = Math.abs(s.rate) > 60;
      const enabled = !navigating && planet && s.earthFX.terrain && !!renderer && !light() && !fast;
      const budget = enabled ? (high() ? 9 : 4) : 0;
      const status = navigating ? s.detailLabel : terrain.update(camera, budget, now, reduced.matches);
      s.detailLabel = fast ? "Local imagery pauses above 60×." : status;

      u.atmosphere.value = +s.earthFX.atmosphere;
      u.relief.value = +(s.earthFX.terrain && planet && !simpler && !!u.heightMap.value.image);
      u.steps.value = high() && quality > 0.9 ? 9 : 5;
      u.volume.value = +volume;
      u.storms.value = +(s.earthFX.lightning && !reduced.matches && s.showSun && Math.abs(s.rate) <= 1);

      const frozen = reduced.matches || !s.rate || s.power;
      const t = (s.time + Math.min(120, Math.max(0, Date.now() - s.now)) * s.rate) / 1000;
      u.drift.value = reduced.matches ? 0 : (t % 864000) / 864000;
      u.stormTime.value = reduced.matches ? 0 : t % 86400;

      earth.clouds.visible = volume;
      earth.haze.visible = planet && s.earthFX.atmosphere;
      earth.aurora.visible = planet && s.earthFX.aurora;
      if (spaceScene?.update(camera, keyLight.position, now, reduced.matches)) request();

      if (
        renderer &&
        !frozen &&
        planet &&
        !document.hidden &&
        !effectTimer &&
        ((s.earthFX.aurora && (!light() || s.polarFocus)) || (s.showClouds && u.storms.value))
      ) {
        effectTimer = window.setTimeout(
          () => {
            effectTimer = 0;
            request();
          },
          high() ? 70 : 115,
        );
      }

      if (moonTag.value)
        label(moonTag.value, spaceScene && s.showMoonOrbit && !showMoon && !touring ? spaceScene.moon.position : null);
      u.technical!.value = +(s.style === "Atlas" && !!u.atlas.value.image);
      u.lighting!.value = +s.showSun;

      u.cloudAmount!.value =
        s.showClouds && s.style === "Earth"
          ? T.MathUtils.lerp(0.68, 0.98, T.MathUtils.smoothstep(2.3 - camera.position.length(), 0, 1.22))
          : 0;

      u.sunDirection!.value.fromArray(sun);
      layers.update(!flight && !touring && !showMoon && !s.polarFocus, keyLight.position);
      track.visible = s.showPath && !flight && !touring && !showMoon && !s.polarFocus && s.path.length > 1;
      cloud.render(width, renderer?.getPixelRatio() ?? 1, !flight && !touring && !showMoon && !s.polarFocus);
      if (renderer) renderer.render(scene, camera);
      else software!.render(camera, maps);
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

    function drawPath() {
      layers.rebuild();
      request();
    }

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();
    drawPath();
    positions();

    const effects = [
      watch(() => s.panel, request),
      watch([() => s.style, () => s.showClouds, () => s.showSun, () => s.earthFX.terrain], assets.loadBase),
      watch(() => s.data, positions),

      watch(
        () => s.layers,
        () => {
          drawPath();
          layers.formation();
          request();
        },
        { deep: true },
      ),

      watch(
        () => s.power,
        () => {
          resetTextures();
          resize();
        },
      ),

      watch(
        () => s.time,
        () => {
          if (!s.power && s.rate && !reduced.matches && s.mode === "Globe" && renderer && s.mask.length) request();
        },
      ),

      watch(
        () => s.earthFX.quality,
        () => {
          resetTextures();
          resize();
        },
      ),

      watch(() => s.earthFX, request, { deep: true }),
      watch(() => (s.observedClouds && s.showClouds && s.style === "Earth" ? observationDay(s.now) : null), weather, {
        immediate: true,
      }),

      watch(() => s.path, drawPath),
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
          () => s.showPath,
          () => s.showSun,
          () => s.showClouds,
          () => s.showStars,
          () => s.showMoonOrbit,
          () => s.footprint,
          () => s.shells,
          () => s.lens,
          aim,
        ],
        request,
      ),

      watch(
        () => s.selected,
        () => {
          aim.value = { yaw: 0, pitch: 0 };
        },
      ),
    ];

    const detachInput = bindSceneInput(
      canvas,
      s,
      aim,
      setLens,
      () => navigation.isRide,
      (point) => (project(point) ? tmp : null),
    );

    cleanup = () => {
      detachInput();
      dispose();
      recovery.dispose();
      effects.forEach((stop) => stop());
      ro.disconnect();
      navigation.dispose();
      clearTimeout(effectTimer);
      clearTimeout(detailTimer);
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
        ? 'Simulated satellite view. Drag or use arrows to look around. Press Home to recenter.'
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
      <small>
        {{
          s.lens === "Chase" ? model + " · illustrative" : aim.pitch || aim.yaw ? "Free look" : "Drag to look around"
        }}
      </small>

      <button
        v-if="aim.pitch || aim.yaw"
        class="icon"
        aria-label="Recenter camera"
        @click="setLens(s.lens)"
      >
        <PhArrowCounterClockwise />
      </button>
    </div>
  </template>
</template>
