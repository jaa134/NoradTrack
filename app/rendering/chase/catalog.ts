interface ModelDefinition {
  file: string;
  ids?: readonly number[];
  pattern?: RegExp;
}

const catalog = {
  // Match stable mission IDs first. The three Tiangong modules share the assembled station.
  ISS: { file: "iss", ids: [25544] },
  Hubble: { file: "hubble", ids: [20580] },
  Tiangong: { file: "tiangong", ids: [48274, 53239, 54216] },
  Landsat: { file: "landsat", ids: [39084, 49260] },
  "GOES-R": { file: "goes", ids: [41866, 43226, 51850, 60133] },
  Gravitas: { file: "gravitas", ids: [68495] },
  LAGEOS: { file: "lageos", ids: [8820, 22195] },
  Aqua: { file: "aqua", ids: [27424] },
  SWOT: { file: "swot", ids: [54754] },
  "Sentinel-5P": { file: "sentinel5p", ids: [42969] },

  // Communications. Exclude temporary launch names and unidentified objects.
  Starlink: { file: "starlink", pattern: /^STARLINK[- ]\d+\b/ },
  OneWeb: { file: "oneweb", pattern: /^ONEWEB-\d+$/ },
  "Amazon Leo": { file: "kuiper", pattern: /^KUIPER-\d+$/ },
  "Iridium NEXT": { file: "iridium", pattern: /^IRIDIUM 1\d{2}$/ },
  BlueBird: { file: "bluebird", pattern: /^SPACEMOBILE-\d+$/ },
  Qianfan: { file: "qianfan", pattern: /^QIANFAN-\d+$/ },
  Guowang: { file: "guowang", pattern: /^HULIANWANG DIGUI-\d+$/ },
  Geesat: { file: "geesat", pattern: /^GEESAT-\d+ \d+$/ },
  Rassvet: { file: "rassvet", pattern: /^RASSVET-3 \d+$/ },
  Globalstar: { file: "globalstar", pattern: /^GLOBALSTAR M(?:07[3-9]|0[89]\d|10\d)$/ },
  O3b: { file: "o3b", pattern: /^O3B (?:PFM|FM\d+)$/ },
  "O3b mPOWER": { file: "mpower", pattern: /^O3B MPOWER F\d+$/ },
  Kinéis: { file: "kineis", pattern: /^KINEIS-\d+[A-E]$/ },
  "SITRO-AIS": { file: "sitro", pattern: /^SITRO-AIS[- ]\d+(?: \([^)]+\))?$/ },

  // Navigation. The Galileo suffix distinguishes these from unrelated GSAT satellites.
  GPS: { file: "gps", pattern: /^(?:NAVSTAR|GPS) / },
  Galileo: { file: "galileo", pattern: /^GSAT\d{4} \(GALILEO[- ]/ },
  "GLONASS-M": { file: "glonassm", pattern: /^COSMOS \d+ \[GLONASS-M\]$/ },
  "GLONASS-K": { file: "glonassk", pattern: /^COSMOS \d+ \[GLONASS-K1?\]$/ },
  "BeiDou-3": { file: "beidou", pattern: /^BEIDOU-3 M\d+$/ },

  // Earth observation and hosted payloads.
  "Planet Dove": { file: "dove", pattern: /^FLOCK [0-9A-Z]+-\d+$/ },
  "LEMUR-2": { file: "lemur", pattern: /^LEMUR-2[- ]/ },
  ICEYE: { file: "iceye", pattern: /^ICEYE-X\d+$/ },
  "HawkEye 360": { file: "hawk", pattern: /^HAWK-\d+[ABC]$/ },
  "Capella Acadia": { file: "acadia", pattern: /^CAPELLA-\d+ \(ACADIA-\d+\)$/ },
  NewSat: { file: "nusat", pattern: /^NUSAT-\d+(?: \([^)]+\))?$/ },
  ION: { file: "ion", pattern: /^ION SCV-\d+(?: \([^)]+\))?$/ },
  "Sentinel-1": { file: "sentinel1", pattern: /^SENTINEL-1[A-D]$/ },
  "Sentinel-2": { file: "sentinel2", pattern: /^SENTINEL-2[A-C]$/ },
  "Sentinel-3": { file: "sentinel3", pattern: /^SENTINEL-3[A-C]$/ },
  "Sentinel-6": { file: "sentinel6", pattern: /^SENTINEL-6[AB]$/ },

  // Loft’s YAM missions use several platforms and instrument layouts.
  "YAM · LeoStella": { file: "yam", pattern: /^YAM-[356]$/ },
  "YAM · VanZyl": { file: "vanzyl", pattern: /^YAM-7$/ },
  "YAM · Longbow": { file: "longbow", pattern: /^YAM-[89]$/ },
  "YAM · EarthDaily": { file: "earthdaily", pattern: /^YAM-1[0-9]$/ },

  Generic: { file: "generic" },
} satisfies Record<string, ModelDefinition>;

export type Model = keyof typeof catalog;
export const models = Object.keys(catalog) as Model[];

const missions = new Map<number, Model>();
const families: [RegExp, Model][] = [];

for (const model of models) {
  const { ids, pattern }: ModelDefinition = catalog[model];
  for (const id of ids ?? []) missions.set(id, model);
  if (pattern) families.push([pattern, model]);
}

export function modelFor(id: number, name: string): Model {
  const mission = missions.get(id);
  if (mission) return mission;

  for (const [pattern, family] of families) {
    if (pattern.test(name)) return family;
  }

  return "Generic";
}

export type ModelQuality = "compact" | "standard" | "high";

export function modelQuality(
  level: "Light" | "Auto" | "High",
  compact: boolean,
  maxSize: number,
): ModelQuality | undefined {
  if (level === "Light" || maxSize < 1024) return;
  if (level === "High" && maxSize >= 3072) return "high";
  return (compact && level === "Auto") || maxSize < 2048 ? "compact" : "standard";
}

export function modelURL(model: Model, quality: ModelQuality) {
  return `/models/${catalog[model].file}-${quality}.glb`;
}
