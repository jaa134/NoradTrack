import type { Sample } from "../lib/orbit";
import type { useTracker } from "../stores/tracker";

export type TrailColor = ReturnType<typeof useTracker>["layers"]["color"];

export function trailTint(sample: Sample, mode: TrailColor) {
  if (mode === "Solid") return "#77f6d7";
  if (mode === "Sunlight") return sample.lit ? "#ffd28a" : "#8897ff";

  if (sample.height < 2000) return "#69ecde";
  if (sample.height < 30000) return "#9cb8ff";
  return "#ffad9d";
}

// Limit extrapolation after a seek or a delayed worker response.
export function frameOffsetSeconds(frameTime: number, time: number, rate: number) {
  const seconds = (time - frameTime) / 1000;
  const limit = Math.max(4, Math.abs(rate) * 0.4);

  return rate && Math.abs(seconds) <= limit ? seconds : 0;
}
