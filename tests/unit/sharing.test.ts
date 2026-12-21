import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { shareSatellite } from "../../app/lib/sharing";

describe("satellite sharing", () => {
  const writeText = vi.fn();

  beforeEach(() => {
    writeText.mockReset();
    vi.stubGlobal("location", new URL("https://example.org/?lat=40&lon=-105&at=old#private"));
    vi.stubGlobal("navigator", { clipboard: { writeText } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends only the satellite name and clean live link to the share sheet", async () => {
    const share = vi.fn();
    Object.assign(navigator, { share });
    await shareSatellite(25544, "ISS (ZARYA)", "Globe");
    expect(share).toHaveBeenCalledWith({ title: "ISS · NoradTrack", url: "https://example.org/?sat=25544&view=Globe" });
    expect(writeText).not.toHaveBeenCalled();
  });

  it("leaves the clipboard alone when the user cancels", async () => {
    const share = vi.fn().mockRejectedValue(new DOMException("Canceled", "AbortError"));
    Object.assign(navigator, { share });
    expect(await shareSatellite(25544, "ISS", "Ride")).toBe("");
    expect(writeText).not.toHaveBeenCalled();
  });

  it("copies a paused link when sharing is unsupported or blocked", async () => {
    const share = vi.fn().mockRejectedValue(new DOMException("Blocked", "NotAllowedError"));

    for (const device of [{}, { share, canShare: () => false }, { share }]) {
      vi.stubGlobal("navigator", { ...device, clipboard: { writeText } });
      expect(await shareSatellite(48274, "CSS", "Sky", 0)).toContain("Copied link");

      expect(writeText).toHaveBeenLastCalledWith(
        "https://example.org/?sat=48274&view=Sky&at=1970-01-01T00%3A00%3A00.000Z",
      );
    }

    expect(share).toHaveBeenCalledOnce();
    expect(writeText).toHaveBeenCalledTimes(3);
  });

  it("displays the link for manual copying if clipboard access fails", async () => {
    writeText.mockRejectedValue(new Error("Clipboard unavailable"));
    expect(await shareSatellite(20580, "HST", "Map")).toBe("https://example.org/?sat=20580&view=Map");
  });

  it("never sends a local file path", async () => {
    vi.stubGlobal("location", new URL("file:///private/index.html"));
    expect(await shareSatellite(25544, "ISS", "Globe")).toContain("hosted site");
    expect(writeText).not.toHaveBeenCalled();
  });
});
