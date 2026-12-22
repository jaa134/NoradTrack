import * as T from "three";
import { makeGlobe } from "./globe";
import { textureURL } from "./texturePaths";
import { createTerrainCache } from "./terrain/cache";
import { cloudObservation } from "./cloudData";
import type { useTracker } from "../stores/tracker";

// The file prefix and shader uniform can differ from the logical map name.
const layers = {
  earth: { file: "earth", uniform: "day" },
  night: { file: "lights", uniform: "night" },
  clouds: { file: "clouds", uniform: "weather" },
  height: { file: "height", uniform: "heightMap" },
  atlas: { file: "atlas", uniform: "atlas" },
} as const;

type Layer = keyof typeof layers;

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

  function texture(path: string, ready?: (t: T.Texture) => void, t = new T.Texture()) {
    t.wrapS = T.RepeatWrapping;
    t.anisotropy = Math.min(4, renderer?.capabilities.getMaxAnisotropy() ?? 1);

    queue.push(async () => {
      for (let trial = 0; trial < 3 && !disposed; trial++) {
        try {
          const image = await loader.loadAsync(textureURL(path));
          if (disposed) return;
          t.image = image;
          t.needsUpdate = true;
          ready?.(t);
          request();
          return;
        } catch {
          if (trial === 2) {
            if (!disposed && !ready) s.notice = "A surface texture could not be loaded.";
            return;
          }

          await new Promise((resolve) => setTimeout(resolve, 250 * (trial + 1)));
        }
      }
    });

    pump();
    return t;
  }

  const maps = {
    earth: new T.Texture(),
    night: new T.Texture(),
    clouds: new T.Texture(),
    atlas: new T.Texture(),
    height: new T.Texture(),
  };

  const queued = new Set<Layer>();
  const highResolution = new Map<Layer, T.Texture>();
  let qualityVersion = 0;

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
      texture(mapPath(layer, scale), undefined, maps[layer]);
    }
  }

  loadBase();

  const terrain = createTerrainCache(request);
  const earth = makeGlobe(maps, terrain);
  const { uniforms } = earth;

  function resetTextures() {
    qualityVersion++;

    for (const [layer, map] of highResolution) {
      map.dispose();
      uniforms[layers[layer].uniform].value = maps[layer];
    }

    highResolution.clear();
  }

  function upgrade() {
    if (!renderer || light()) return;

    const resolution = high() && renderer.capabilities.maxTextureSize >= 4096 ? 4096 : 2048;
    if (resolution <= scale) return;

    const version = qualityVersion;

    for (const layer of activeLayers()) {
      if (highResolution.has(layer) || !enabled(layer)) continue;

      const map = texture(mapPath(layer, resolution), (loaded) => {
        // A quality change can invalidate a download while it is in flight.
        if (version !== qualityVersion) {
          loaded.dispose();
          return;
        }

        uniforms[layers[layer].uniform].value = loaded;
      });

      highResolution.set(layer, map);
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

  const moonMap = renderer ? texture("moon-1024") : new T.Texture();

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

  return { loadBase, earth, terrain, maps, moonMap, resetTextures, upgrade, weather, dispose };
}
