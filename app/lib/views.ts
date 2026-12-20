import { PhGlobeHemisphereWest, PhMapTrifold, PhBinoculars, PhRocketLaunch, PhBroadcast } from "@phosphor-icons/vue";

// The order also defines the number keys in the explorer and its shortcut guide.
export const views = [
  ["Globe", PhGlobeHemisphereWest],
  ["Map", PhMapTrifold],
  ["Ride", PhRocketLaunch],
  ["Sky", PhBinoculars],
  ["Radar", PhBroadcast],
] as const;
