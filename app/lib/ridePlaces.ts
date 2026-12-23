import atlas from "../assets/data/ridePlaces.json";
import { R, rad, type Place } from "./orbit";

type City = [name: string, longitude: number, latitude: number, region: number, priority: number];

const cities = atlas.cities as City[];
const cellsPerDegree = atlas.rows.length / 180;
const searchRadiusKm = 75;

// Keep the original latitude order for taps. Larger cities get first choice
// of screen space when placing labels on the moving globe.
export const cityMarkers = [...cities]
  .sort((a, b) => b[4] - a[4])
  .map(([name, lon, lat, region]) => ({
    name,
    lon,
    lat,
    country: atlas.regions[region]!,
  }));

export const islandMarkers = (atlas.islands as [string, number, number][]).map(([name, lon, lat]) => ({
  name,
  lon,
  lat,
}));

// Each latitude strip stores alternating exclusive east edges and region IDs.
export function regionAt({ lat, lon }: Place) {
  const y = Math.floor((90 - lat) * cellsPerDegree);
  const row = atlas.rows[Math.max(0, Math.min(atlas.rows.length - 1, y))]!;
  const x = ((((lon + 180) % 360) + 360) % 360) * cellsPerDegree;

  for (let i = 0; i < row.length; i += 2) {
    if (x < row[i]!) return atlas.regions[row[i + 1]!]!;
  }

  return atlas.regions[0]!;
}

function firstCityNorthOf(latitude: number) {
  let lower = 0;
  let upper = cities.length;

  while (lower < upper) {
    const middle = (lower + upper) >>> 1;
    if (cities[middle]![2] < latitude) lower = middle + 1;
    else upper = middle;
  }

  return lower;
}

export function describeSurface({ lat, lon }: Place) {
  const latitudeSpan = searchRadiusKm / (R * rad);
  const cosine = Math.cos(lat * rad);
  let best = Math.sin(searchRadiusKm / (2 * R)) ** 2;
  let city: City | undefined;

  // Only visit the narrow band within reach of the tap. Compare haversines
  // so that cities across the date line remain valid candidates.
  for (let i = firstCityNorthOf(lat - latitudeSpan); i < cities.length; i++) {
    const candidate = cities[i]!;
    const [, x, y] = candidate;
    if (y > lat + latitudeSpan) break;

    const north = Math.sin((y - lat) * rad * 0.5);
    const east = Math.sin((x - lon) * rad * 0.5);
    const distance = north * north + cosine * Math.cos(y * rad) * east * east;

    if (distance < best) {
      best = distance;
      city = candidate;
    }
  }

  if (!city) return { name: regionAt({ lat, lon }), country: "", km: null };

  return {
    name: city[0],
    country: atlas.regions[city[3]]!,
    km: Math.round(2 * R * Math.asin(Math.sqrt(best))),
  };
}
