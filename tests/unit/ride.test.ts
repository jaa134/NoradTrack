import { PerspectiveCamera } from "three";
import { describe, expect, it } from "vitest";
import { normal } from "../../app/lib/orbit";
import { describeSurface, regionAt } from "../../app/lib/ridePlaces";
import { rideLabelLayout } from "../../app/rendering/rideLabelLayout";
import { surfaceAt } from "../../app/rendering/sceneInput";

describe("Ride locations", () => {
  it("wraps longitude and clamps the poles", () => {
    const water = { lat: -45, lon: 179 };
    expect(describeSurface(water).name).toBe("South Pacific Ocean");
    expect(describeSurface({ ...water, lon: -181 })).toEqual(describeSurface(water));
    expect(describeSurface({ lat: 90, lon: 0 }).name).toBe("Arctic Ocean");
    expect(describeSurface({ lat: -90, lon: 90 }).name).toBe("Antarctica");
  });

  it("finds the closest city within 75 km of a tap and falls back to a region", () => {
    expect(describeSurface({ lat: 51.502, lon: -0.119 })).toEqual({
      name: "London",
      country: "United Kingdom",
      km: 0,
    });

    const point = { lat: 51.4, lon: 10.6 };
    expect(regionAt(point)).toBe("Germany");
    const city = describeSurface(point);
    expect(city.name).toBe("Göttingen");
    expect(city.km).toBeGreaterThan(30);
    expect(city.km).toBeLessThanOrEqual(75);
    expect(describeSurface({ lat: 0, lon: -150 }).km).toBeNull();
  });

  it("projects labels onto the visible surface and limits their number on small screens", () => {
    const camera = new PerspectiveCamera(65, 1, 0.001, 10);
    camera.position.set(...normal({ lat: 51.502, lon: -0.119 })).multiplyScalar(1.066);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    const { layout } = rideLabelLayout();
    const labels = layout(camera, 390, 844);
    const london = labels.find((label) => label.anchor.name === "London")!;
    expect(london.x).toBeCloseTo(195, 0);
    expect(london.y).toBeCloseTo(422, 0);
    expect(labels.length).toBeLessThanOrEqual(4);

    camera.lookAt(camera.position.clone().multiplyScalar(2));
    camera.updateMatrixWorld();
    expect(layout(camera, 390, 844)).toHaveLength(0);
  });

  it("keeps cities stable over a small move and clears space for the controls", () => {
    const camera = new PerspectiveCamera(64, 1.5, 0.001, 10);
    camera.position.set(...normal({ lat: 51.5, lon: -0.12 })).multiplyScalar(1.066);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    const { layout } = rideLabelLayout();
    const names = () => layout(camera, 1200, 800).map((label) => label.anchor.name);
    const first = names();
    expect(first).toContain("London");
    camera.rotateY(0.001);
    camera.updateMatrixWorld();
    expect(names()).toEqual(first);

    const controls = [{ left: 500, right: 700, top: 300, bottom: 500 }];
    const labels = layout(camera, 1200, 800, controls);
    expect(labels.some((label) => label.anchor.name === "London")).toBe(false);
  });

  it("restores a hidden city label when the Chase model zooms out or leaves the frame", () => {
    // Place Perth near the spacecraft's edge, away from competing city labels.
    const camera = new PerspectiveCamera(64, 1.5, 0.001, 10);
    camera.position.set(...normal({ lat: -31.95, lon: 115.86 })).multiplyScalar(1.066);
    camera.lookAt(0, 0, 0);
    camera.rotateY(0.36);
    camera.updateMatrixWorld();

    const { layout } = rideLabelLayout();
    const showsPerth = (zoom: number) =>
      layout(camera, 1200, 800, [], zoom).some((label) => label.anchor.name === "Perth");

    expect(showsPerth(1)).toBe(false);
    expect(showsPerth(0.65)).toBe(true);
    expect(showsPerth(1)).toBe(false);
    expect(showsPerth(0)).toBe(true);
  });

  it.each([
    { below: false, controls: [] },
    { below: true, controls: [{ left: 110, right: 290, top: 100, bottom: 148 }] },
  ])("opens a city pin and lets the far edge dismiss it (below = $below)", ({ below, controls }) => {
    const camera = new PerspectiveCamera(64, 1, 0.001, 10);
    camera.position.set(...normal({ lat: 51.502, lon: -0.119 })).multiplyScalar(1.066);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    const { layout, pick } = rideLabelLayout();
    const draw = () => layout(camera, 400, 400, controls);
    expect(draw().some((label) => label.anchor.name === "London")).toBe(true);

    pick(camera, 0, 0, 400, 400);
    const pin = draw().find((label) => label.kind === "pin")!;
    expect(pin.anchor.name).toBe("London");
    expect(pin.top === pin.y).toBe(below);

    const edge = below ? pin.bottom - 7 : pin.top + 7;
    pick(camera, 0, 1 - edge / 200, 400, 400);
    expect(draw().some((label) => label.kind === "pin")).toBe(false);
  });

  it("slides a pin beside the selection when the camera buttons block the space above it", () => {
    const camera = new PerspectiveCamera(64, 1, 0.001, 10);
    camera.position.set(...normal({ lat: 51.502, lon: -0.119 })).multiplyScalar(1.066);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    const { layout, pick } = rideLabelLayout();
    const controls = [
      { left: 110, right: 290, top: 100, bottom: 148 },
      { left: 10, right: 170, top: 235, bottom: 290 },
    ];
    const draw = () => layout(camera, 400, 400, controls);
    const city = draw().find((label) => label.anchor.name === "London")!;
    pick(camera, 0, 0, 400, 400);
    const pin = draw().find((label) => label.kind === "pin")!;

    expect(pin.top).toBe(city.y);
    expect(pin.x - pin.halfWidth).toBeGreaterThan(controls[1]!.right);
    expect(pin.x + pin.pinOffset).toBeCloseTo(city.x);
  });

  it("refreshes nearby cities when a flight jumps to a different hemisphere", () => {
    const camera = new PerspectiveCamera(64, 1.5, 0.001, 10);
    const { layout } = rideLabelLayout();

    for (const [name, lat, lon] of [
      ["London", 51.5, -0.12],
      ["Sydney", -33.86, 151.21],
    ] as const) {
      camera.position.set(...normal({ lat, lon })).multiplyScalar(1.066);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      const labels = layout(camera, 1200, 800);
      expect(labels.some((label) => label.anchor.name === name)).toBe(true);
    }
  });

  it("uses quiet island and water labels where there are few cities", () => {
    const camera = new PerspectiveCamera(64, 1.5, 0.001, 10);
    const { layout } = rideLabelLayout();

    function regions(lat: number, lon: number) {
      camera.position.set(...normal({ lat, lon })).multiplyScalar(1.066);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      return layout(camera, 1200, 800)
        .filter((label) => label.kind === "region")
        .map((label) => label.anchor.name);
    }

    expect(regions(71.81, -40.33)).toContain("Greenland");
    expect(regions(-45, 179)).toEqual(["South Pacific Ocean"]);
  });

  it("uses the camera orientation for a tap and ignores space beyond the horizon", () => {
    const camera = new PerspectiveCamera(70, 1.8);
    camera.position.set(0, 0, -2);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    const hit = surfaceAt(camera, 0, 0)!;
    expect(hit.lat).toBeCloseTo(0);
    expect(hit.lon).toBeCloseTo(90);
    expect(surfaceAt(camera, 1, 1)).toBeNull();
  });
});
