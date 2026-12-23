import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { modelFor, modelQuality, models, modelURL } from "../../app/rendering/chase/catalog";

describe("Spacecraft catalog", () => {
  it.each([
    // Stations, telescopes and individual missions
    [25544, "ISS (ZARYA)", "iss"],
    [48274, "CSS (TIANHE)", "tiangong"],
    [53239, "CSS (WENTIAN)", "tiangong"],
    [54216, "CSS (MENGTIAN)", "tiangong"],
    [20580, "HST", "hubble"],
    [8820, "LAGEOS 1", "lageos"],
    [22195, "LAGEOS 2", "lageos"],
    [39084, "LANDSAT 8", "landsat"],
    [49260, "LANDSAT 9", "landsat"],
    [41866, "GOES 16", "goes"],
    [60133, "GOES 19", "goes"],
    [27424, "AQUA", "aqua"],
    [54754, "SWOT", "swot"],
    [42969, "SENTINEL-5P", "sentinel5p"],

    // Navigation
    [43873, "NAVSTAR 77 (USA 289)", "gps"],
    [11, "GPS BIIR", "gps"],
    [37846, "GSAT0101 (GALILEO-PFM)", "galileo"],
    [67162, "GSAT0234 (GALILEO 34)", "galileo"],
    [32275, "COSMOS 2433 [GLONASS-M]", "glonassm"],
    [40315, "COSMOS 2501 [GLONASS-K]", "glonassk"],
    [100744, "COSMOS 2620 [GLONASS-K1]", "glonassk"],
    [43001, "BEIDOU-3 M1", "beidou"],

    // Communications
    [64776, "STARLINK-34637", "starlink"],
    [1, "STARLINK-11072 [DTC]", "starlink"],
    [44057, "ONEWEB-0012", "oneweb"],
    [63724, "KUIPER-00008", "kuiper"],
    [41917, "IRIDIUM 106", "iridium"],
    [61045, "SPACEMOBILE-003", "bluebird"],
    [60379, "QIANFAN-1", "qianfan"],
    [62323, "HULIANWANG DIGUI-01", "guowang"],
    [52785, "GEESAT-1 01", "geesat"],
    [68360, "RASSVET-3 1", "rassvet"],
    [37188, "GLOBALSTAR M079", "globalstar"],
    [39188, "O3B FM5", "o3b"],
    [2, "O3B PFM", "o3b"],
    [54755, "O3B MPOWER F1", "mpower"],
    [60079, "KINEIS-1B", "kineis"],
    [57176, "SITRO-AIS 5 (KATYS)", "sitro"],
    [1, "SITRO-AIS-64", "sitro"],

    // Earth observation
    [58271, "FLOCK 4Q-16", "dove"],
    [42837, "LEMUR-2-GREENBERG", "lemur"],
    [2, "LEMUR-2 CALLUM-K-J", "lemur"],
    [43800, "ICEYE-X2", "iceye"],
    [47502, "HAWK-2C", "hawk"],
    [57693, "CAPELLA-11 (ACADIA-1)", "acadia"],
    [52184, "NUSAT-26 (M SOMERVILLE)", "nusat"],
    [47504, "ION SCV-002", "ion"],
    [39634, "SENTINEL-1A", "sentinel1"],
    [40697, "SENTINEL-2A", "sentinel2"],
    [41335, "SENTINEL-3A", "sentinel3"],
    [66514, "SENTINEL-6B", "sentinel6"],

    // Hosted payloads
    [68495, "GRAVITAS", "gravitas"],
    [48915, "YAM-3", "yam"],
    [55076, "YAM-5", "yam"],
    [59126, "YAM-6", "yam"],
    [60504, "YAM-7", "vanzyl"],
    [63254, "YAM-8", "longbow"],
    [66694, "YAM-9", "longbow"],
    [64580, "YAM-10", "earthdaily"],
    [69884, "YAM-17", "earthdaily"],
  ] as const)("maps %s to its own model or constellation", (id, name, file) => {
    expect(modelURL(modelFor(id, name), "compact")).toBe(`/models/${file}-compact.glb`);
  });

  it.each([
    "",
    "GSAT-8",
    "GOES 15",
    "LANDSAT 7",
    "IRIDIUM 33",
    "LEMUR-1",
    "ONEWEB R/B",
    "YAM-1",
    "YAM-100",
    "YAMAL 402",
    "AQUA",
    "QIANFAN 17 OBJECT T",
    "HULIANWANG JISHU SHIYAN",
    "GLOBALSTAR M072",
    "SENTINEL-1A DEB",
    "BEIDOU-3 G1",
    "HAWK-A",
    "COSMOS 2501",
    "CAPELLA-2 (SEQUOIA)",
    "ION SCV-002 DEB",
  ])("uses the generic design for an unrecognized or ambiguous name (%s)", (name) => {
    const model = modelFor(99999, name);
    expect(model).toBe("Generic");
    expect(modelURL(model, "standard")).toBe("/models/generic-standard.glb");
  });

  it("gives a known mission ID priority over a missing or conflicting catalog name", () => {
    expect(modelFor(25544, "")).toBe("ISS");
    expect(modelFor(20580, "STARLINK-1234")).toBe("Hubble");
  });

  it("respects the device limit, display size and selected quality", () => {
    expect(modelQuality("Light", false, 8192)).toBeUndefined();
    expect(modelQuality("Auto", true, 8192)).toBe("compact");
    expect(modelQuality("Auto", false, 8192)).toBe("standard");
    expect(modelQuality("High", true, 4096)).toBe("high");
    expect(modelQuality("High", true, 3072)).toBe("high");
    expect(modelQuality("High", true, 3071)).toBe("standard");
    expect(modelQuality("High", true, 2048)).toBe("standard");
    expect(modelQuality("High", false, 1024)).toBe("compact");
    expect(modelQuality("High", false, 512)).toBeUndefined();
  });

  it("registers each model file exactly once", () => {
    const tiers = ["compact", "standard", "high"] as const;
    const expected = models.flatMap((model) => tiers.map((tier) => modelURL(model, tier)));
    const files = readdirSync("public/models").filter((file) => file.endsWith(".glb"));
    expect(expected.sort()).toEqual(files.map((file) => "/models/" + file).sort());
  });
});
