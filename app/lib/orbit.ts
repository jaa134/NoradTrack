import type { Contact } from "./radar";
import {
  eciToEcf,
  eciToGeodetic,
  geodeticToEcf,
  ecfToLookAngles,
  gstime,
  json2satrec,
  propagate,
  type SatRec,
  type OMMJsonObject,
} from "satellite.js";
import { computeSubSolarPoint } from "./sun";
import Papa from "papaparse";

export const R = 6371;
export const rad = Math.PI / 180;
export type XYZ = [number, number, number];
export type Place = { lat: number; lon: number; elevation?: number };

export type ObjectInfo = {
  id: number;
  name: string;
  code: string;
  period: number;
  inclination: number;
  epoch: number;
};

export type RecordEntry = { info: ObjectInfo; sat: SatRec };

export type Sample = Place & {
  p: XYZ;
  forward: XYZ;
  time: number;
  height: number;
  speed: number;
  az: number;
  el: number;
  range: number;
  lit: boolean;
};

export type Pass = {
  endReason?: "shadow" | "light" | "elevation" | "limit";
  id: number;
  start: Sample;
  peak: Sample;
  end: Sample;
  visible: boolean;
};

export type Frame = {
  contacts?: Contact[];
  velocity?: Float32Array;
  slots?: number[];
  time: number;
  id: number;
  points: Float32Array;
  detail: Sample | null;
  count: number;
};

export type Group = "all" | "saved" | "starlink" | "gps" | "stations" | "none";
const stations = [25544, 48274];
export const featured = [25544, 48274, 20580, 49260, 60133];

export function includes(info: ObjectInfo, group: Group, saved: number[]) {
  switch (group) {
    case "all":
      return true;
    case "saved":
      return saved.includes(info.id);
    case "starlink":
      return info.name.startsWith("STARLINK");
    case "gps":
      return info.name.includes("NAVSTAR") || info.name.startsWith("GPS ");
    case "stations":
      return stations.includes(info.id);
    case "none":
      return false;
  }
}

const numericFields = [
  "MEAN_MOTION",
  "INCLINATION",
  "ECCENTRICITY",
  "RA_OF_ASC_NODE",
  "ARG_OF_PERICENTER",
  "MEAN_ANOMALY",
  "BSTAR",
  "MEAN_MOTION_DOT",
  "MEAN_MOTION_DDOT",
];

const requiredColumns = ["OBJECT_NAME", "OBJECT_ID", "NORAD_CAT_ID", "EPOCH", ...numericFields];
const decimal = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;

function orbitEpoch(value: string) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z?$/.test(value)) return NaN;
  const epoch = Date.parse(value.replace(/Z?$/, "Z"));
  // Date.parse can normalize invalid days, such as February 30, into another month.
  return Number.isFinite(epoch) && new Date(epoch).toISOString().slice(0, 19) === value.slice(0, 19) ? epoch : NaN;
}

export function parseCatalog(csv: string) {
  const table = Papa.parse<Record<string, string>>(csv.trim(), {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (key) => key.trim(),
  });
  const fields = table.meta.fields ?? [];
  if (
    table.errors.length ||
    fields[0] !== "OBJECT_NAME" ||
    requiredColumns.some((key) => !fields.includes(key)) ||
    Object.keys(table.meta.renamedHeaders ?? {}).length
  )
    throw new Error("Incomplete orbital data");
  const records: RecordEntry[] = [];
  const seen = new Set<number>();

  for (const o of table.data) {
    const id = Number(o.NORAD_CAT_ID);
    const epoch = orbitEpoch(o.EPOCH ?? "");
    if (
      !/^\d+$/.test(o.NORAD_CAT_ID ?? "") ||
      !Number.isSafeInteger(id) ||
      id <= 0 ||
      seen.has(id) ||
      !Number.isFinite(epoch) ||
      !o.OBJECT_NAME?.trim() ||
      numericFields.some((key) => !decimal.test(o[key]?.trim() ?? "") || !Number.isFinite(Number(o[key]))) ||
      Number(o.MEAN_MOTION) <= 0 ||
      Number(o.ECCENTRICITY) < 0 ||
      Number(o.ECCENTRICITY) >= 1 ||
      Number(o.INCLINATION) < 0 ||
      Number(o.INCLINATION) > 180
    )
      throw new Error("Invalid or duplicate orbital record");

    const sat = json2satrec(o as unknown as OMMJsonObject);
    if (!Number.isFinite(sat.no + sat.inclo + sat.ecco + sat.nodeo + sat.argpo + sat.mo + sat.bstar))
      throw new Error("Unusable orbital elements");
    seen.add(id);

    records.push({
      info: {
        id,
        name: o.OBJECT_NAME,
        code: o.OBJECT_ID || "",
        period: 1440 / Number(o.MEAN_MOTION),
        inclination: Number(o.INCLINATION),
        epoch,
      },
      sat,
    });
  }

  if (!records.length) throw new Error("No usable orbital records");
  return records;
}

// Scene axes are ECEF X, Z, -Y. All distances in the scene use Earth radii.
function toScene(x: number, y: number, z: number): XYZ {
  return [x / R, z / R, -y / R];
}

export function observerPosition(place: Place): XYZ {
  const p = geodeticToEcf({
    latitude: place.lat * rad,
    longitude: place.lon * rad,
    height: (place.elevation ?? 0) / 1000,
  });
  return toScene(p.x, p.y, p.z);
}

export function normal({ lat, lon }: Place): XYZ {
  const c = Math.cos(lat * rad);
  return [c * Math.cos(lon * rad), Math.sin(lat * rad), -c * Math.sin(lon * rad)];
}

export function sunAt(time: number) {
  const { latitude: lat, longitude: lon } = computeSubSolarPoint(new Date(time));
  return normal({ lat, lon });
}

export function dot(a: XYZ, b: XYZ) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

// Apparent angular radius of the Sun in radians, shared by the orbital
// calculations, shadow overlay and solar disc renderer.
export const solarAngularRadius = 0.0046;

// Signed angular distance of the solar center from Earth's limb.
function solarClearance(p: XYZ, sun: XYZ) {
  const along = dot(p, sun);
  if (along >= 0) return Math.PI / 2;
  const distance = Math.sqrt(dot(p, p));
  return Math.acos(Math.min(1, -along / distance)) - Math.asin(Math.min(1, 1 / distance));
}

export function illumination(p: XYZ, sun: XYZ) {
  const gap = solarClearance(p, sun);
  return gap < -solarAngularRadius ? "Umbra" : gap < solarAngularRadius ? "Penumbra" : "Sunlit";
}

// Approximate the limb as a straight edge across the small solar disc.
export function sunFraction(p: XYZ, sun: XYZ) {
  const x = solarClearance(p, sun) / solarAngularRadius;
  if (x <= -1) return 0;
  if (x >= 1) return 1;
  return (Math.acos(-x) + x * Math.sqrt(1 - x * x)) / Math.PI;
}

export function sunlit(p: XYZ, sun: XYZ) {
  return illumination(p, sun) !== "Umbra";
}

export function sample(sat: SatRec, time: number, place: Place | null): Sample | null {
  const date = new Date(time);
  const state = propagate(sat, date);
  if (!state?.position) return null;

  const g = gstime(date),
    ecf = eciToEcf(state.position, g);
  const p = toScene(ecf.x, ecf.y, ecf.z);
  const geo = eciToGeodetic(state.position, g);
  if (!Number.isFinite(geo.height + geo.latitude + geo.longitude) || geo.height < 0) return null;

  const { x, y, z } = state.velocity;
  const look = place
    ? ecfToLookAngles(
        { latitude: place.lat * rad, longitude: place.lon * rad, height: (place.elevation ?? 0) / 1000 },
        ecf,
      )
    : null;

  const velocity = eciToEcf(state.velocity, g);
  const forward: XYZ = [velocity.x, velocity.z, -velocity.y];

  return {
    time,
    p,
    forward,
    lat: geo.latitude / rad,
    lon: geo.longitude / rad,
    height: geo.height,
    speed: Math.hypot(x, y, z),
    lit: sunlit(p, sunAt(time)),
    az: look ? look.azimuth / rad : 0,
    el: look ? look.elevation / rad : -90,
    range: look?.rangeSat ?? 0,
  };
}

export function trail(object: RecordEntry, time: number, place: Place | null) {
  const points: Sample[] = [];
  const period = Math.min(object.info.period, 1440) * 60000;

  for (let i = -120; i <= 120; i++) {
    const pt = sample(object.sat, time + (period * i) / 240, place);
    if (pt) points.push(pt);
  }

  return points;
}

export function compass(az: number) {
  return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round((az + 360) / 45) % 8]!;
}

// Sky, Finder and Ride need a few positions, without holes for the rest of the catalog.
export function compactFrame(
  records: RecordEntry[],
  time: number,
  id: number,
  place: Place | null,
  slots: number[],
): Frame {
  const subset = slots.map((i) => records[i]!);
  return { ...frame(subset, time, id, place), slots };
}

export function frame(
  records: RecordEntry[],
  time: number,
  id: number,
  place: Place | null,
  indices?: number[],
  smooth = false,
  reuse?: Float32Array,
): Frame {
  const date = new Date(time),
    g = gstime(date);
  const points = reuse?.length === records.length * 3 ? reuse.fill(0) : new Float32Array(records.length * 3);
  const velocity = smooth ? new Float32Array(points.length) : undefined;
  let count = 0,
    detail: Sample | null = null;

  for (let j = 0; j < (indices?.length ?? records.length); j++) {
    const i = indices ? indices[j]! : j;
    if (!records[i]) continue;
    const { sat, info } = records[i]!;

    if (info.id === id) {
      detail = sample(sat, time, place);
      if (!detail) continue;

      if (!velocity) {
        points.set(detail.p, i * 3);
        count++;
        continue;
      }
    }

    const state = propagate(sat, date);
    if (!state?.position) continue;
    const { x, y, z } = eciToEcf(state.position, g);
    if (!Number.isFinite(x + y + z) || x * x + y * y + z * z < 6356 * 6356) continue;
    points[3 * i] = x / R;
    points[3 * i + 1] = z / R;
    points[3 * i + 2] = -y / R;

    if (velocity) {
      const v = eciToEcf(state.velocity, g);
      const w = 7.292115e-5;
      velocity[3 * i] = (v.x + w * y) / R;
      velocity[3 * i + 1] = v.z / R;
      velocity[3 * i + 2] = (-v.y + w * x) / R;
    }

    count++;
  }

  return { time, id, detail, points, count, velocity };
}
