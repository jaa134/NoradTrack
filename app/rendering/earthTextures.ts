import * as T from "three";
import { makeGlobe } from "./globe";
import { textureURL } from "./texturePaths";
import { createTerrainCache } from "./terrain/cache";
import { createImageryFade } from "./terrain/fade";
import { cloudObservation } from "./cloudData";
import type { useTracker } from "../stores/tracker";

// The file prefix and shader uniform can differ from the logical map name.
const layers = {
  earth: { file: "earth", uniform: "day" },
  night: { file: "lights", uniform: "night" },
  clouds: { file: "clouds", uniform: "weather" },
  height: { file: "height", uniform: "heightMap" },
  atlas: { file: "atlas/world", uniform: "atlas" },
} as const;

type Layer = keyof typeof layers;

interface TextureOptions {
  fallback?: string;
  upgrade?: Layer;
}

const earthLayers = ["earth", "night", "clouds", "height"] as const;
const atlasLayers = ["atlas"] as const;

function mapPath(layer: Layer, size: number) {
  return `${layers[layer].file}-${size}`;
}

export function earthTextures(
  s: ReturnType<typeof useTracker>,
  renderer: T.WebGLRenderer | null,
  request: () => void,
  scale: number,
  light: () => boolean,
  high: () => boolean,
) {
  let disposed = false;
  const loader = new T.ImageLoader();

  const maps = {
    earth: new T.Texture(),
    night: new T.Texture(),
    clouds: new T.Texture(),
    atlas: new T.Texture(),
    height: new T.Texture(),
  };

  const queued = new Set<Layer>();
  const highResolution = new Map<Layer, T.Texture>();

  const terrain = createTerrainCache(request);
  const earth = makeGlobe(maps, terrain);
  const { uniforms } = earth;

  const upgrades = {
    earth: { fade: createImageryFade(), blend: uniforms.dayBlend },
    night: { fade: createImageryFade(), blend: uniforms.nightBlend },
  };
  const fades = Object.values(upgrades);

  function applyUpgrade(layer: Layer, map: T.Texture) {
    uniforms[layers[layer].uniform].value = map;
    if (layer !== "earth" && layer !== "night") return;

    // An upgrade can beat a retry of the base map. Never blend from a blank image.
    const { fade, blend } = upgrades[layer];
    fade.reset();
    blend.value = maps[layer].image ? 0 : 1;
  }

  function updateFades(now: number, reducedMotion: boolean) {
    for (const { fade, blend } of fades) {
      if (blend.value < 1) blend.value = fade.opacity(now, reducedMotion);
    }

    if (uniforms.dayBlend.value < 1 || uniforms.nightBlend.value < 1) request();
  }

  // Give the catalog and UI priority, even on slow mobile connections. Limit the
  // concurrent image decodes and recover from temporary network interruptions.
  const queue: Array<() => Promise<void>> = [];
  let loading = 0;

  function pump() {
    if (disposed || loading >= 2) return;

    const start = queue.shift();
    if (!start) return;
    loading++;

    start().finally(() => {
      loading--;
      pump();
    });
  }

  function queueTexture(map: T.Texture, path: string, { fallback = path, upgrade }: TextureOptions = {}) {
    map.wrapS = T.RepeatWrapping;
    map.anisotropy = Math.min(4, renderer?.capabilities.getMaxAnisotropy() ?? 1);

    // A resize or quality change can invalidate both waiting and in-flight upgrades.
    const current = () => !disposed && (!upgrade || highResolution.get(upgrade) === map);

    queue.push(async () => {
      for (let trial = 0; trial < 3 && current(); trial++) {
        const last = trial === 2;
        let image: HTMLImageElement;

        try {
          image = await loader.loadAsync(textureURL(last ? fallback : path));
        } catch {
          if (!current()) return;

          if (last) {
            if (!upgrade) s.notice = "A surface texture could not be loaded.";
            return;
          }

          await new Promise((resolve) => setTimeout(resolve, 250 * (trial + 1)));
          continue;
        }

        if (!current()) return;
        map.image = image;
        map.needsUpdate = true;
        if (upgrade) applyUpgrade(upgrade, map);
        request();
        return;
      }
    });

    pump();
  }

  function activeLayers() {
    return s.style === "Atlas" ? atlasLayers : earthLayers;
  }

  function enabled(layer: Layer) {
    if (layer === "night") return s.showSun;
    if (layer === "clouds") return s.showClouds;
    if (layer === "height") return !!renderer && s.earthFX.terrain;
    return true;
  }

  function loadBase() {
    for (const layer of activeLayers()) {
      if (queued.has(layer) || !enabled(layer)) continue;

      queued.add(layer);

      if (layer === "atlas" && renderer) {
        // On the final attempt try another distance field. The software
        // renderer's color map cannot be used by the Atlas shader.
        const fallback = mapPath(layer, scale === 2048 ? 1024 : 2048);
        queueTexture(maps[layer], mapPath(layer, scale), { fallback });
      } else {
        const path = layer === "atlas" ? `atlas-${scale}` : mapPath(layer, scale);
        queueTexture(maps[layer], path);
      }
    }
  }

  loadBase();

  function resetTextures() {
    for (const [layer, map] of highResolution) {
      map.dispose();
      uniforms[layers[layer].uniform].value = maps[layer];
    }

    highResolution.clear();
    uniforms.dayBlend.value = uniforms.nightBlend.value = 1;
  }

  function upgrade() {
    if (!renderer || light()) return;

    const resolution = high() && renderer.capabilities.maxTextureSize >= 4096 ? 4096 : 2048;
    if (resolution <= scale) return;

    for (const layer of activeLayers()) {
      if (highResolution.has(layer) || !enabled(layer)) continue;
      if (maps[layer].width >= resolution) continue;

      const map = new T.Texture();
      highResolution.set(layer, map);
      queueTexture(map, mapPath(layer, resolution), { upgrade: layer });
    }
  }

  let daily: T.Texture | undefined;
  let pending: AbortController | undefined;

  async function weather(day: string | null) {
    pending?.abort();
    pending = undefined;
    uniforms.observed.value = 0;
    daily?.dispose();
    daily = undefined;
    uniforms.observations.value = maps.clouds;
    s.weatherLabel = "";
    request();
    if (!day || !renderer) return;
    const controller = (pending = new AbortController());

    try {
      const res = await cloudObservation(day, controller.signal);

      if (disposed || pending !== controller || !s.observedClouds) {
        res.map.dispose();
        return;
      }

      daily = res.map;
      daily.wrapS = T.RepeatWrapping;
      daily.needsUpdate = true;
      uniforms.observations.value = daily;
      uniforms.observed.value = 1;

      s.weatherLabel =
        (res.archived ? "Saved" : "Aqua MODIS") +
        " · " +
        res.date +
        " UTC. Daily coverage with simulated depth. Gaps use modeled clouds.";
    } catch {
      if (!disposed && pending === controller) s.weatherLabel = "Observations unavailable. Showing simulated clouds.";
    } finally {
      if (pending === controller) pending = undefined;
      request();
    }
  }

  const moonMap = new T.Texture();
  if (renderer) queueTexture(moonMap, "moon-1024");

  function dispose() {
    disposed = true;
    queue.length = 0;
    pending?.abort();
    daily?.dispose();
    terrain.dispose();
    earth.noise.dispose();
    moonMap.dispose();
    Object.values(maps).forEach((t) => t.dispose());
    highResolution.forEach((map) => map.dispose());
  }

  return { loadBase, earth, terrain, maps, moonMap, resetTextures, upgrade, updateFades, weather, dispose };
}
