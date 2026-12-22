<script setup lang="ts">
  import Map from "ol/Map.js";
  import type MapEvent from "ol/MapEvent.js";
  import View from "ol/View.js";
  import { equals, type Extent } from "ol/extent.js";
  import { defaults } from "ol/interaction/defaults.js";
  import { satelliteName } from "../lib/display";
  import { normal } from "../lib/orbit";
  import { mapExtent, mapProjection } from "../rendering/basemap/grid";
  import { createBasemap, mapStyles } from "../rendering/basemap/layers";
  import { frameScheduler } from "../rendering/frameScheduler";
  import { pinLabel, horizonLine, shadeMap } from "../rendering/mapLayers";
  import { trailTint } from "../rendering/orbitSamples";
  import { mapMarkers } from "../rendering/mapMarkers";
  import { narrowWidth } from "../rendering/viewport";
  import { useTracker } from "../stores/tracker";

  const s = useTracker();
  const target = ref<HTMLDivElement>();
  const runners = ref<HTMLCanvasElement>();
  const canvas = ref<HTMLCanvasElement>();

  let cleanup = () => {};

  onMounted(() => {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const pixelRatio = Math.min(devicePixelRatio, 2);

    const basemap = createBasemap({
      pixelRatio,
      compact: innerWidth < 760 || matchMedia("(pointer: coarse)").matches,
      reducedMotion: reduced.matches,
    });

    const view = new View({
      projection: mapProjection,
      center: [0, 0],
      zoom: 1,
      maxZoom: 8,
      extent: mapExtent,
      showFullExtent: true,
      enableRotation: false,
    });

    const map = new Map({
      target: target.value,
      controls: [],
      interactions: defaults({ altShiftDragRotate: false, pinchRotate: false }),
      layers: basemap.layers,
      pixelRatio: s.power ? 1 : pixelRatio,
      maxTilesLoading: 2,
      view,
    });

    const el = canvas.value!;
    const ctx = el.getContext("2d")!;
    const { paint, hits, clusterTargets } = mapMarkers(ctx, s);
    const shade = shadeMap();

    const duration = (n: number) => (reduced.matches ? 0 : n);
    let wasMoved = false;
    let pendingFocus = false;

    const touched = () => {
      pendingFocus = false;
      wasMoved = true;
    };

    map.on("pointerdrag", touched);
    target.value!.addEventListener("wheel", touched);
    target.value!.addEventListener("touchmove", touched);

    // Animate only the small path markers between worker frames.
    const motion = runners.value!,
      moving = motion.getContext("2d")!;
    let pathPixel: ((lon: number, lat: number) => [number, number]) | undefined;
    let pinBoxes: ReturnType<typeof pinLabel>[] = [];

    function animate() {
      moving.clearRect(0, 0, motion.width, motion.height);
      if (!pathPixel || !s.showPath || s.power || !s.rate || s.panel || reduced.matches || document.hidden) return;
      const phase = ((((s.time % 5000) + 5000) % 5000) / 5000) * 12;

      for (let i = phase; i < s.path.length - 1; i += 12) {
        const j = Math.floor(i),
          f = i - j,
          pt = s.path[j]!,
          next = s.path[j + 1]!;
        if (Math.abs(next.lon - pt.lon) > 180) continue;
        const [a, b] = pathPixel(pt.lon + (next.lon - pt.lon) * f, pt.lat + (next.lat - pt.lat) * f);
        if (pinBoxes.some((box) => box && Math.abs(a - box.x) < box.width / 2 + 4 && Math.abs(b - box.y + 4) < 12))
          continue;
        moving.beginPath();
        moving.arc(a, b, 2.6, 0, 2 * Math.PI);
        moving.fillStyle = trailTint(pt, s.layers.color);
        moving.fill();
      }
    }

    function draw() {
      if (document.hidden || (s.panel && s.panel !== "Layers" && window.innerWidth <= narrowWidth)) return;

      const size = map.getSize();
      if (!size) return;

      const [w, h] = size as [number, number];
      const ratio = map.getPixelRatio();
      const width = Math.round(w * ratio);
      const height = Math.round(h * ratio);

      if (el.width !== width || el.height !== height) {
        motion.width = w;
        motion.height = h;
        el.width = width;
        el.height = height;
      }

      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const a = map.getPixelFromCoordinate([-180, 90]),
        b = map.getPixelFromCoordinate([180, -90]);
      if (!a || !b) return;

      const x0 = a[0]!,
        y0 = a[1]!,
        sx = (b[0]! - x0) / 360,
        sy = (b[1]! - y0) / 180;
      const x = (lon: number) => x0 + (180 + lon) * sx,
        y = (lat: number) => y0 + (90 - lat) * sy;
      pathPixel = (lon, lat) => [x(lon), y(lat)];

      const origin = el.getBoundingClientRect();
      const reserved = Array.from(
        document.querySelectorAll<HTMLElement>(".map-options, .tools, .immersive, .actions, .summary"),
      )
        .filter((n) => n.offsetWidth && getComputedStyle(n).visibility !== "hidden")
        .map((n) => {
          const r = n.getBoundingClientRect();
          return {
            left: r.left - origin.left,
            right: r.right - origin.left,
            top: r.top - origin.top,
            bottom: r.bottom - origin.top,
          };
        });

      const pins = [
        { point: s.detail, name: satelliteName(s.selected, s.selectedInfo?.name), color: "#78ffe2" },
        { point: s.place, name: "Observer", color: "#ffce85" },
      ].flatMap(({ point, name, color }) => {
        if (!point) return [];
        const px = x(point.lon),
          py = y(point.lat);
        const selected = point === s.detail;
        const radius = selected ? 12 : 7;
        reserved.push({ left: px - radius, right: px + radius, top: py - radius, bottom: py + radius });
        return [{ px, py, selected, name, color }];
      });

      ctx.font = "600 12px system-ui";

      pinBoxes = pins.map(({ name, px, py }) => {
        const width = Math.min(ctx.measureText(name).width, w / 2 - 20);
        return pinLabel(px, py, width, w, h, reserved);
      });

      animate();
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, y0, 360 * sx, 180 * sy);
      ctx.clip();
      const light = s.layers.base === "Light";
      if (s.showSun) ctx.drawImage(shade(s.time, s.layers.twilight), x0, y0, 360 * sx, 180 * sy);

      if (s.footprint && s.detail) {
        ctx.lineWidth = 2;
        ctx.strokeStyle = light ? "#0e5969" : "#73fdc9";
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        let prev = Infinity;

        for (const pt of horizonLine(s.detail)) {
          if (Math.abs(pt.lon - prev) > 180) ctx.moveTo(x(pt.lon), y(pt.lat));
          else ctx.lineTo(x(pt.lon), y(pt.lat));
          prev = pt.lon;
        }

        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (s.showPath) {
        ctx.lineWidth = 2.5;
        ctx.lineCap = "round";

        for (let i = 1; i < s.path.length; i++) {
          const a = s.path[i - 1]!,
            b = s.path[i]!;
          if (Math.abs(b.lon - a.lon) > 180) continue;
          ctx.globalAlpha = b.time < s.time ? 0.58 : 1;
          ctx.beginPath();
          ctx.moveTo(x(a.lon), y(a.lat));
          ctx.lineTo(x(b.lon), y(b.lat));
          ctx.strokeStyle = trailTint(b, s.layers.color);
          ctx.stroke();
        }

        ctx.globalAlpha = 1;
      }

      paint({ w, h, x, y, sx, sy, x0, y0, light, reserved });
      ctx.restore();

      for (let i = pins.length - 1; i >= 0; i--) {
        const { px, py, color, selected, name } = pins[i]!;

        if (selected) {
          ctx.beginPath();
          ctx.arc(px, py, 11, 0, 2 * Math.PI);
          ctx.fillStyle = "#73fadd3c";
          ctx.fill();
          ctx.strokeStyle = light ? "#035e58" : "#73fadd";
          ctx.lineWidth = 1.3;
          ctx.stroke();
        }

        ctx.beginPath();
        ctx.arc(px, py, 5, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = "#03111c";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.font = "600 12px system-ui";
        ctx.lineWidth = 4;
        ctx.lineJoin = "round";
        const label = pinBoxes[i];
        if (!label) continue;
        ctx.textAlign = "center";
        ctx.strokeText(name, label.x, label.y, label.width);
        ctx.fillText(name, label.x, label.y, label.width);
      }
    }

    const fit = () => {
      pendingFocus = false;
      view.fit(mapExtent, { padding: [12, 12, 12, 12] });
      s.mapZoom = null;
      wasMoved = true;
    };

    const { request: schedule, dispose } = frameScheduler(draw);
    let lastExtent: Extent | undefined;
    let lastResolution: number | undefined;

    // Tile arrivals and fades render the basemap without moving any markers.
    // The store watchers below still redraw changes to the satellites and UI.
    function onMapRender({ frameState }: MapEvent) {
      if (!frameState?.extent) return;

      const { extent, viewState } = frameState;
      if (lastExtent && equals(lastExtent, extent) && lastResolution === viewState.resolution) return;

      lastExtent = extent;
      lastResolution = viewState.resolution;
      schedule();
    }

    map.on("postrender", onMapRender);

    map.on("singleclick", (e) => {
      const [lon, lat] = e.coordinate;

      if (s.picking) {
        if (lon != null && lat != null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) s.observe({ lat, lon });
        return;
      }

      if (
        s.detail &&
        Math.hypot(
          e.pixel[0]! - map.getPixelFromCoordinate([s.detail.lon, s.detail.lat])[0]!,
          e.pixel[1]! - map.getPixelFromCoordinate([s.detail.lon, s.detail.lat])[1]!,
        ) < 15
      ) {
        s.panel = "Details";
        return;
      }

      let distance = (e.originalEvent as PointerEvent).pointerType === "touch" ? 24 : 19,
        best = -1;

      for (let j = 0; j < hits.length; j += 3) {
        const d = Math.hypot(hits[j]! - e.pixel[0]!, hits[j + 1]! - e.pixel[1]!);

        if (d < distance) {
          best = hits[j + 2]!;
          distance = d;
        }
      }

      if (best <= -2) {
        touched();

        view.animate({
          center: clusterTargets.get(best) ?? e.coordinate,
          zoom: Math.min(8, (view.getZoom() ?? 1) + 1.65),
          duration: duration(380),
        });
      } else if (best >= 0) {
        s.select(s.catalogue[best]!.id, false);
        s.panel = "Details";
      } else s.panel = null;
    });

    function focus() {
      const pt = s.detail;
      if (!pt || !pendingFocus) return;
      touched();
      view.cancelAnimations();

      view.animate({
        center: [pt.lon, pt.lat],
        zoom: Math.max(view.getZoom() ?? 0, 2),
        duration: duration(420),
      });
    }

    const effects = [
      watch(
        [() => s.layers.base, () => s.lightGraphics],
        ([style, lightGraphics]) => basemap.setStyle(style, lightGraphics),
        { immediate: true },
      ),

      watch(
        () => s.power,
        (power) => map.setPixelRatio(power ? 1 : pixelRatio),
      ),

      watch(() => s.layers, schedule, { deep: true }),

      watch(
        () => s.time,
        () => {
          if (s.showPath && s.path.length && !s.power && !reduced.matches && s.rate && !s.panel) animate();
        },
      ),

      watch(
        [
          () => s.data,
          () => s.panel,
          () => s.footprint,
          () => s.mask,
          () => s.showSun,
          () => s.showPath,
          () => s.place,
          () => s.path,
          () => s.power,
        ],
        schedule,
        { flush: "post" },
      ),

      watch(
        () => s.zoomToken,
        (v, old) => {
          touched();
          view.animate({ zoom: (view.getZoom() ?? 0) + (v > old ? 1 : -1), duration: duration(200) });
        },
      ),

      watch(() => s.homeToken, fit),
      watch(
        () => s.focusToken,
        () => {
          pendingFocus = true;
          focus();
        },
      ),
      watch(() => s.detail, focus),
    ];

    if (s.mapCenter) {
      view.setZoom(s.mapZoom ?? Math.max(2, Math.log2(Math.max(1, target.value!.clientWidth / 256)) + 1));
      view.setCenter([s.mapCenter.lon, s.mapCenter.lat]);
    } else if (target.value!.clientWidth < target.value!.clientHeight * 1.45) {
      view.setResolution(180 / target.value!.clientHeight);
      const point = (s.picking ? null : s.detail) ?? s.place;
      view.setCenter([point?.lon ?? -27, point?.lat ?? 20]);
      pendingFocus = !!(s.selected && !s.picking && !s.detail);
      wasMoved = true;
    } else {
      fit();
      wasMoved = false;
    }

    cleanup = () => {
      if (wasMoved || s.mapCenter) {
        const [lon = 0, lat = 0] = view.getCenter() ?? [];
        s.mapCenter = { lat, lon };
        s.mapZoom = view.getZoom() ?? 2;
        const distance = Math.max(1.045, 1 + ((map.getSize()?.[0] ?? 660) * (view.getResolution() ?? 0.01)) / 65);
        s.globeEye = normal({ lat, lon }).map((n) => n * Math.min(5, distance)) as [number, number, number];
      }

      target.value?.removeEventListener("wheel", touched);
      target.value?.removeEventListener("touchmove", touched);
      effects.forEach((fn) => fn());
      map.un("postrender", onMapRender);
      dispose();
      map.setTarget(undefined);
      map.dispose();
      basemap.dispose();
    };
  });

  onBeforeUnmount(() => cleanup());
</script>

<template>
  <div
    ref="target"
    class="surface"
    :class="{ picking: s.picking, daylight: s.layers.base === 'Light' }"
    aria-label="World map"
  />

  <canvas
    ref="canvas"
    class="surface overlay"
  />

  <canvas
    ref="runners"
    aria-hidden="true"
    class="surface runners"
    style="pointer-events: none"
  />

  <div
    v-if="!s.panel"
    class="map-options glass"
  >
    <button
      v-for="base in mapStyles"
      :key="base"
      :aria-pressed="s.layers.base === base"
      @click="s.layers.base = base"
    >
      {{ base }}
    </button>
  </div>
</template>
