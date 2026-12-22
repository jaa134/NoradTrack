import type { Mode } from "../stores/tracker";
import { views } from "./views";

interface ExplorerLink {
  view: Mode;
  satellite: number;
  at?: number;
}

const defaultSatellite = 25544;
const clearedSelection = "none";

function parseSatelliteId(value: string | null) {
  // Distinguish a deliberate clear from an omitted or invalid ID.
  if (value === clearedSelection) return 0;
  if (!value || !/^\d+$/.test(value)) return defaultSatellite;

  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : defaultSatellite;
}

export function parseExplorerUrl({ searchParams }: URL): ExplorerLink {
  const requestedView = searchParams.get("view");
  const at = Date.parse(searchParams.get("at") ?? "");

  return {
    view: views.find(([name]) => name === requestedView)?.[0] ?? "Globe",
    satellite: parseSatelliteId(searchParams.get("sat")),
    at: Number.isFinite(at) ? at : undefined,
  };
}

export function buildExplorerUrl(base: string, { satellite, view, at }: ExplorerLink) {
  const url = new URL(base);
  const { searchParams } = url;

  searchParams.set("sat", satellite === 0 ? clearedSelection : String(satellite));
  searchParams.set("view", view);

  if (at === undefined) searchParams.delete("at");
  else searchParams.set("at", new Date(at).toISOString());

  return url;
}
