import Feature from "ol/Feature.js";
import MultiLineString from "ol/geom/MultiLineString.js";
import Polygon, { fromExtent } from "ol/geom/Polygon.js";
import VectorLayer from "ol/layer/Vector.js";
import VectorSource from "ol/source/Vector.js";
import Fill from "ol/style/Fill.js";
import Stroke from "ol/style/Stroke.js";
import Style from "ol/style/Style.js";
import { mapExtent } from "./grid";

const gridSpacing = 15;

function createGraticule() {
  const lines = [];

  for (let lon = -180 + gridSpacing; lon < 180; lon += gridSpacing) {
    lines.push([
      [lon, -90],
      [lon, 90],
    ]);
  }

  for (let lat = -90 + gridSpacing; lat < 90; lat += gridSpacing) {
    lines.push([
      [-180, lat],
      [180, lat],
    ]);
  }

  const grid = new Feature(new MultiLineString(lines));

  grid.setStyle(
    new Style({
      stroke: new Stroke({ color: "rgba(121, 182, 200, 0.24)", width: 1 }),
      zIndex: 2,
    }),
  );

  return grid;
}

// Opening Satellite directly should skip the country download.
async function loadAtlasFeatures() {
  const { default: polygons } = await import("../../assets/data/atlasPolygons.json");

  const ocean = new Feature(fromExtent(mapExtent));
  ocean.setStyle(new Style({ fill: new Fill({ color: "#061625" }), zIndex: 0 }));

  const countryStyle = new Style({
    fill: new Fill({ color: "#12405a" }),
    stroke: new Stroke({ color: "#5792a8", width: 1 }),
    zIndex: 1,
  });

  const countries = polygons.map((rings) => {
    const country = new Feature(new Polygon(rings));
    country.setStyle(countryStyle);
    return country;
  });

  return [ocean, ...countries, createGraticule()];
}

// Light recolors the same vector layer in CSS.
export function createAtlasLayer() {
  return new VectorLayer({
    visible: false,
    extent: mapExtent,
    source: new VectorSource({ loader: loadAtlasFeatures, wrapX: false }),
    updateWhileInteracting: true,
    updateWhileAnimating: true,
  });
}
