import { ecfToLookAngles } from "satellite.js";
import { normal, rad, sunAt, R, sunlit, dot, type Place, type XYZ } from "./orbit";
export type Contact = {
  index: number;
  az: number;
  el: number;
  visible: boolean;
  lit: boolean;
  distance: number;
  low: boolean;
};
export function overhead(points: Float32Array, indices: number[], place: Place, time: number, minimum: number) {
  const origin = {
    latitude: place.lat * rad,
    longitude: place.lon * rad,
    height: (place.elevation ?? 0) / 1000,
  };
  const up = normal(place),
    sun = sunAt(time),
    dark = dot(up, sun) <= Math.sin(-6 * rad);
  const contacts: Contact[] = [];
  for (const index of indices) {
    const i = index * 3;
    const x = points[i]!,
      y = points[i + 1]!,
      z = points[i + 2]!;
    if (x * up[0] + y * up[1] + z * up[2] < 0.996) continue;
    const look = ecfToLookAngles(origin, { x: x * R, y: -z * R, z: y * R });
    const el = look.elevation / rad;
    if (!(el >= 0)) continue;
    const pos: XYZ = [x, y, z],
      lit = sunlit(pos, sun);
    const low = Math.hypot(x, y, z) * R - R < 2000;
    contacts.push({
      index,
      az: look.azimuth / rad,
      el,
      low,
      lit,
      distance: look.rangeSat,
      visible: dark && low && lit && el >= minimum,
    });
  }
  return contacts;
}
