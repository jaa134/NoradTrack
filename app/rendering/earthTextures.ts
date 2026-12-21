import * as T from "three";
import { makeGlobe } from "./globe";
import { terrainCache, textureURL } from "./terrain";
import { cloudObservation } from "./cloudData";
import type { useTracker } from "../stores/tracker";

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
  const queued = new Set<string>();

  function loadBase() {
    function need(name: keyof typeof maps) {
      if (queued.has(name)) return;
      queued.add(name);
      texture(name + "-" + scale, undefined, maps[name]);
    }

    if (s.style === "Atlas") {
      need("atlas");
      return;
    }

    need("earth");
    if (s.showSun) need("night");
    if (s.showClouds) need("clouds");
    if (renderer && s.earthFX.terrain) need("height");
  }

  loadBase();
  const terrain = terrainCache(request);
  const earth = makeGlobe(maps, terrain);
  const u = earth.uniforms;
  const hd = new Map<string, T.Texture>();
  let qualityVersion = 0;

  function resetTextures() {
    qualityVersion++;
    for (const t of hd.values()) t.dispose();
    hd.clear();
    u.weather.value = maps.clouds;
    u.day.value = maps.earth;
    u.night.value = maps.night;
    u.atlas.value = maps.atlas;
    u.heightMap.value = maps.height;
  }

  function upgrade() {
    if (!renderer || light()) return;
    const res = high() && renderer.capabilities.maxTextureSize >= 4096 ? 4096 : 2048;
    if (res <= scale) return;
    const version = qualityVersion;
    const layers = s.style === "Atlas" ? (["atlas"] as const) : (["earth", "night", "clouds", "height"] as const);

    for (const layer of layers) {
      if (hd.has(layer) || (layer === "clouds" && !s.showClouds) || (layer === "height" && !s.earthFX.terrain))
        continue;
      const t = texture(layer + "-" + res, (loaded) => {
        if (version !== qualityVersion) {
          loaded.dispose();
          return;
        }

        const key =
          layer === "clouds" ? "weather" : layer === "earth" ? "day" : layer === "height" ? "heightMap" : layer;
        u[key].value = loaded;
      });
      hd.set(layer, t);
    }
  }

  let daily: T.Texture | undefined;
  let pending: AbortController | undefined;

  async function weather(day: string | null) {
    pending?.abort();
    pending = undefined;
    u.observed.value = 0;
    daily?.dispose();
    daily = undefined;
    u.observations.value = maps.clouds;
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
      u.observations.value = daily;
      u.observed.value = 1;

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
    hd.forEach((t) => t.dispose());
  }

  return { loadBase, earth, terrain, maps, moonMap, u, resetTextures, upgrade, weather, dispose };
}
