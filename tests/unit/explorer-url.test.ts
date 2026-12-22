import { describe, expect, it } from "vitest";
import { buildExplorerUrl, parseExplorerUrl } from "../../app/lib/explorerUrl";
import { views } from "../../app/lib/views";

const base = "https://example.org/tracker/?campaign=sky#explore";

describe("explorer links", () => {
  it.each(views.map(([name]) => name))("round trips a paused %s view without losing the surrounding URL", (view) => {
    const state = { view, satellite: 48274, at: Date.parse("2026-12-20T01:06:16.000Z") };
    const url = buildExplorerUrl(base, state);

    expect(parseExplorerUrl(url)).toEqual(state);
    expect(url.pathname).toBe("/tracker/");
    expect(url.searchParams.get("campaign")).toBe("sky");
    expect(url.hash).toBe("#explore");
  });

  it("distinguishes a cleared selection from the initial ISS and removes stale preview times", () => {
    const url = buildExplorerUrl("https://example.org/?sat=20580&at=old", { view: "Map", satellite: 0 });
    expect(url.searchParams.get("sat")).toBe("none");
    expect(url.searchParams.has("at")).toBe(false);
    expect(parseExplorerUrl(url).satellite).toBe(0);
    expect(parseExplorerUrl(new URL(base)).satellite).toBe(25544);
  });

  it.each(["-1", "0", "abc", "1.5", "1e3", "9007199254740992"])("falls back safely for an invalid ID %s", (id) => {
    const url = new URL(`https://example.org/?view=unknown&sat=${id}&at=invalid`);
    expect(parseExplorerUrl(url)).toEqual({ view: "Globe", satellite: 25544, at: undefined });
  });
});
