import { Matrix4, Quaternion, Vector3, type PerspectiveCamera } from "three";
import { normal, type Place } from "../lib/orbit";
import { cityMarkers, describeSurface, islandMarkers, regionAt } from "../lib/ridePlaces";
import { surfaceAt } from "./sceneInput";

function anchor(point: Place, name: string, detail = "") {
  return { name, detail, position: new Vector3(...normal(point)) };
}

type Anchor = ReturnType<typeof anchor>;

interface Label {
  anchor: Anchor;
  kind: "city" | "region" | "pin";
  x: number;
  y: number;
  halfWidth: number;
  top: number;
  bottom: number;
  pinOffset: number;
}

const cities = cityMarkers.map((city) => anchor(city, city.name, city.country));
const islands = islandMarkers.map((island) => anchor(island, island.name));
export const labelLimit = 9;

export type Bounds = Pick<DOMRect, "left" | "top" | "right" | "bottom">;

// Reserve a screen-space gap around the horizon. A fixed angle at the
// surface lets distant names drift into the sky on short screens.
function horizonThreshold(camera: PerspectiveCamera, height: number) {
  const distance = Math.sqrt(Math.max(0, camera.position.lengthSq() - 1));
  const gapPixels = 32;
  const focalLength = height * camera.projectionMatrix.elements[5]! * 0.5;
  const gap = Math.atan(gapPixels / focalLength);
  const cosine = Math.max(0, Math.cos(gap) - distance * Math.sin(gap));
  return 1 - cosine * cosine;
}

// Nearby frames share a horizon. A unit surface point can gain at most
// the distance the camera moved in the dot product used for visibility.
function horizonCandidates(places: Anchor[]) {
  const margin = 0.04;
  const origin = new Vector3();
  const nearby: Anchor[] = [];

  return (eye: Vector3) => {
    if (origin.distanceToSquared(eye) <= margin * margin) return nearby;

    origin.copy(eye);
    nearby.length = 0;

    for (const place of places) {
      if (eye.dot(place.position) > 1 - margin) nearby.push(place);
    }

    return nearby;
  };
}

const regionSamples = [
  [0, -0.08],
  [0.56, -0.15],
  [-0.56, -0.15],
  [0.15, 0.32],
  [-0.16, -0.42],
] as const;

export function rideLabelLayout() {
  const projection = new Matrix4();
  const screen = new Vector3();
  const nearbyCities = horizonCandidates(cities);
  const nearbyIslands = horizonCandidates(islands);
  const rotation = new Quaternion();
  let visible: Label[] = [];
  let previous: Label[] = [];
  let pin: Anchor | null = null;
  let previousBudget = 0;

  function layout(
    camera: PerspectiveCamera,
    width: number,
    height: number,
    controls: readonly Bounds[] = [],
    chaseZoom = 0,
  ) {
    const reusable = previous;
    previous = visible;
    visible = reusable;
    visible.length = 0;

    const budget = height <= 570 ? 3 : width < 600 ? 4 : labelLimit;

    // Carry labels across small moves. A camera cut should choose fresh
    // priorities for the new view, regardless of the previous lens.
    if (previousBudget !== budget || Math.abs(rotation.dot(camera.quaternion)) < 0.995) previous.length = 0;
    previousBudget = budget;
    rotation.copy(camera.quaternion);
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

    const eye = camera.position;
    const minElevation = horizonThreshold(camera, height);
    const modelSize = Math.min(width, height) * chaseZoom;

    function fits(x: number, halfWidth: number, top: number, bottom: number) {
      if (x < halfWidth || x > width - halfWidth || top < 8 || bottom > height - 12) return false;

      if (
        modelSize > 0 &&
        Math.abs(x - width / 2) < modelSize * 0.34 + halfWidth &&
        top < height / 2 + modelSize * 0.24 &&
        bottom > height / 2 - modelSize * 0.24
      )
        return false;

      for (const rect of controls) {
        if (x + halfWidth < rect.left - 10 || x - halfWidth > rect.right + 10) continue;
        if (top < rect.bottom + 10 && bottom > rect.top - 14) return false;
      }

      for (const other of visible) {
        if (Math.abs(other.x - x) >= halfWidth + other.halfWidth + 30) continue;
        if (top < other.bottom + 30 && bottom > other.top - 30) return false;
      }

      return true;
    }

    function place(target: Anchor, kind: Label["kind"]) {
      const elevation = eye.dot(target.position) - 1;
      if (elevation <= 0 || elevation ** 2 < minElevation * eye.distanceToSquared(target.position)) return false;

      screen.copy(target.position).applyMatrix4(projection);
      if (Math.abs(screen.z) >= 1 || Math.abs(screen.x) >= 1 || Math.abs(screen.y) >= 1) return false;
      if (visible.some((label) => label.anchor.name === target.name)) return false;

      const anchorX = (screen.x + 1) * width * 0.5;
      const y = (1 - screen.y) * height * 0.5;
      const isPin = kind === "pin";
      const titleWidth = target.name.length * (kind === "region" ? 4.8 : 4) + 12;
      const halfWidth = isPin
        ? Math.min(width / 2 - 6, Math.max(titleWidth, target.detail.length * 3.5 + 14))
        : titleWidth;

      if (!isPin) {
        const top = y - 32;
        if (!fits(anchorX, halfWidth, top, y)) return false;
        visible.push({ anchor: target, x: anchorX, y, halfWidth, kind, top, bottom: y, pinOffset: 0 });
        return true;
      }

      // Try the centered pin above and below the city first. Beside a control,
      // slide the card to either side while keeping its dot on the city.
      const pinHeight = 58;
      const inset = halfWidth + 6;
      const centered = Math.max(inset, Math.min(width - inset, anchorX));
      const shift = halfWidth - 8;

      for (const x of [centered, anchorX + shift, anchorX - shift]) {
        const above = fits(x, halfWidth, y - pinHeight, y);
        if (!above && !fits(x, halfWidth, y, y + pinHeight)) continue;
        const top = above ? y - pinHeight : y;
        visible.push({ anchor: target, x, y, halfWidth, kind, top, bottom: top + pinHeight, pinOffset: anchorX - x });
        return true;
      }

      return false;
    }

    if (pin && !place(pin, "pin")) pin = null;

    for (const label of previous) {
      if (label.kind === "city") place(label.anchor, "city");
      if (visible.length >= budget) return visible;
    }

    for (const city of nearbyCities(eye)) {
      place(city, "city");
      if (visible.length >= budget) return visible;
    }

    // In sparse areas, keep up to two names attached to the ground. Islands
    // have fixed anchors. Seas and countries use a visible patch of terrain.
    if (pin || visible.length >= 3) return visible;
    const targetCount = Math.min(budget, visible.length + 2);

    for (const label of previous) {
      if (label.kind === "region") place(label.anchor, "region");
      if (visible.length === targetCount) return visible;
    }

    for (const island of nearbyIslands(eye)) {
      place(island, "region");
      if (visible.length === targetCount) return visible;
    }

    for (const [x, y] of regionSamples) {
      const hit = surfaceAt(camera, x, y);
      if (!hit) continue;
      const name = regionAt(hit);
      if (name === "Open water" || visible.some((label) => label.anchor.name === name)) continue;
      place(anchor(hit, name), "region");
      if (visible.length === targetCount) break;
    }

    return visible;
  }

  function pick(camera: PerspectiveCamera, x: number, y: number, width: number, height: number) {
    const px = (1 + x) * width * 0.5;
    const py = (1 - y) * height * 0.5;
    const hit = visible.find(
      (label) => Math.abs(label.x - px) <= label.halfWidth && py >= label.top - 8 && py <= label.bottom + 8,
    );

    if (hit) {
      pin = hit.kind === "pin" ? null : hit.anchor;
      return;
    }

    const point = surfaceAt(camera, x, y);

    if (!point) {
      pin = null;
      return;
    }

    const { name, country, km } = describeSurface(point);
    const detail = km ? `${country} · ~${km} km away` : country;
    pin = anchor(point, name, detail);
  }

  return { layout, pick };
}
