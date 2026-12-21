import type { Mode } from "../stores/tracker";
import { satelliteName } from "./display";

export async function shareSatellite(id: number, name: string | undefined, view: Mode, at?: number) {
  if (location.protocol === "file:") return "Sharing is available on the hosted site.";

  // Build the link from scratch so incoming query strings and observer coordinates stay private.
  const url = new URL(location.origin + location.pathname);
  url.searchParams.set("sat", String(id));
  url.searchParams.set("view", view);
  if (at !== undefined) url.searchParams.set("at", new Date(at).toISOString());
  const data = { title: satelliteName(id, name) + " · NoradTrack", url: url.href };

  try {
    if (navigator.share && (!navigator.canShare || navigator.canShare(data))) {
      await navigator.share(data);
      return "";
    }
  } catch (error) {
    // Closing the share sheet must not overwrite the user's clipboard.
    if (error instanceof DOMException && error.name === "AbortError") return "";
  }

  try {
    await navigator.clipboard.writeText(url.href);
    return "Copied link without observer coordinates.";
  } catch {
    return url.href;
  }
}
