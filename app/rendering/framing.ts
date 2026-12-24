import type { Vector3 } from "three";
import { normal, rad, type Place, type XYZ } from "../lib/orbit";
import { narrowWidth, shortHeight, type SceneInsets } from "./viewport";

// Keep the viewing direction when refitting Earth on a different screen.
export type GlobeViewState = { direction: XYZ; distance: number | null };
export type MapViewState = "fit" | { center: Place; zoom: number; allowMargins: boolean };

export const homeDiameterRatio = 0.77;
export const maxMapZoom = 8;

// The two cameras share a scale for switching views. Each Earth radius
// above the surface corresponds to about 65 degrees of visible longitude.
const degreesPerRadius = 65;
const minimumAltitude = 0.045;

// OpenLayers uses a 256 CSS pixel world at zoom zero in EPSG:4326.
const zoomZeroWidth = 256;

export function mapViewFromGlobe(eye: Vector3, width: number) {
  const { x, y, z } = eye;
  const altitude = Math.max(minimumAltitude, eye.length() - 1);
  const worldPixels = (Math.max(width, zoomZeroWidth) * 360) / (altitude * degreesPerRadius);
  const zoom = Math.log2(worldPixels / zoomZeroWidth);

  return {
    center: {
      lat: Math.atan2(y, Math.hypot(x, z)) / rad,
      lon: Math.atan2(-z, x) / rad,
    },
    zoom: Math.min(maxMapZoom, Math.max(2.65, zoom)),
    allowMargins: false,
  };
}

export function globeViewFromMap(center: Place, longitudeSpan: number | null): GlobeViewState {
  const distance =
    longitudeSpan === null ? null : Math.min(5, 1 + Math.max(minimumAltitude, longitudeSpan / degreesPerRadius));
  return { direction: normal(center), distance };
}

export function globeFraming(width: number, height: number, insets: SceneInsets) {
  const { top, right, bottom, left } = insets;

  // Keep Earth on the window centerline and leave space for the wider side panel.
  const centeredWidth = width - 2 * Math.max(left, right);
  const available = Math.min(width, height - top - bottom, centeredWidth / homeDiameterRatio);
  const zoom = Math.max(1, available) / Math.min(width, height);

  // Compact screens stack navigation and playback below the scene.
  const compact = width <= narrowWidth || height <= shortHeight;
  return { zoom, offsetY: compact ? (bottom - top) / 2 : 0 };
}

export function worldCoverResolution(width: number, height: number) {
  return Math.min(360 / width, 180 / height);
}

// Allow one automatic zoom step to clear the controls. Near the date line
// or a pole the distance to the map edge can fall all the way to zero.
export function mapCoverResolution(width: number, height: number, point: Place, insets: SceneInsets) {
  const margin = 24;
  const { lat, lon } = point;
  const { top, bottom, left, right } = insets;
  const overview = worldCoverResolution(width, height);
  const clearance = Math.min(
    top ? (90 - lat) / (top + margin) : Infinity,
    bottom ? (90 + lat) / (bottom + margin) : Infinity,
    left ? (180 + lon) / (left + margin) : Infinity,
    right ? (180 - lon) / (right + margin) : Infinity,
  );

  return Math.max(overview / 2, Math.min(overview, clearance));
}
