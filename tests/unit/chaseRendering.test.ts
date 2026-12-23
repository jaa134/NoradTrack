import * as T from "three";
import { describe, expect, it, vi } from "vitest";
import { drawFaded } from "../../app/rendering/chase/fade";
import { createChaseLighting, sunlightIntensity, type EarthUniforms } from "../../app/rendering/chase/lighting";
import { createChaseRenderer } from "../../app/rendering/chase/renderer";
import { createChaseReveal } from "../../app/rendering/chase/reveal";

function setup() {
  const sunDirection = { value: new T.Vector3(1, 0, 0) };
  const earth = { sunDirection } as EarthUniforms;
  const pose = { position: new T.Vector3(0, 1.06, 0), orientation: new T.Quaternion() };

  return { earth, pose };
}

describe("Chase lighting", () => {
  it("dims through the penumbra and restores the same light on rewind", () => {
    const sun = new T.Vector3(1, 0, 0);

    // At y = 1 the line to the Sun grazes Earth, exposing half the disc.
    function brightness(y: number) {
      return sunlightIntensity(sun, new T.Vector3(2, -y, 0));
    }

    const levels = [1.02, 1.004, 1, 0.996, 0.98].map(brightness);
    expect(levels[0]).toBeCloseTo(3.4);
    expect(levels[2]).toBeCloseTo(1.86, 2);
    expect(levels[4]).toBeCloseTo(0.32);
    for (let i = 1; i < levels.length; i++) expect(levels[i]).toBeLessThan(levels[i - 1]!);

    expect(brightness(1.004)).toBe(levels[1]);
  });

  it("reuses a stationary shadow and releases it when its resolution changes", () => {
    const { earth, pose } = setup();
    const scene = new T.Scene();
    const lighting = createChaseLighting(scene, earth);
    const { shadow } = scene.children.find((child) => child instanceof T.DirectionalLight)!;

    lighting.update(pose, "compact");
    expect(shadow.mapSize.x).toBe(512);
    expect(shadow.needsUpdate).toBe(true);

    // Stand in for the target that Three allocates on the first draw.
    shadow.map = new T.WebGLRenderTarget(512, 512);
    const release = vi.spyOn(shadow.map, "dispose");
    lighting.update(pose, "compact");
    expect(shadow.needsUpdate).toBe(false);

    earth.sunDirection.value.set(0, 1, 0);
    lighting.update(pose, "compact");
    expect(shadow.needsUpdate).toBe(true);
    expect(release).not.toHaveBeenCalled();

    lighting.update(pose, "high");
    expect(release).toHaveBeenCalledOnce();
    expect(shadow.mapSize.x).toBe(2048);
    expect(shadow.map).toBeNull();
  });
});

describe("Chase loading effect", () => {
  it("skips the preview on a quick load and fades in only the finished model", () => {
    const reveal = createChaseReveal();
    expect(reveal.sample(10, false, false)).toBeUndefined();
    reveal.begin(10);
    expect(reveal.sample(145, true, false)?.preview).toBe(0);
    expect(reveal.sample(150, false, false)?.preview).toBe(0);
    reveal.sample(200, false, false);
    expect(reveal.sample(277.5, false, false)?.solid).toBeCloseTo(0.5);
    expect(reveal.sample(355, false, false)).toBeUndefined();
  });

  it("keeps the preview through GPU setup and dissolves over 320 ms", () => {
    const reveal = createChaseReveal();
    reveal.begin(0);
    expect(reveal.sample(150, true, false)?.preview).toBe(0);
    expect(reveal.sample(212.5, true, false)?.preview).toBeCloseTo(0.325);
    const waiting = reveal.sample(900, true, false);
    expect(waiting).toMatchObject({ preview: 0.65, solid: 0, wave: 0.9, animate: true });

    expect(reveal.sample(1200, false, false)?.solid).toBe(0);
    expect(reveal.sample(1800, false, false)?.solid).toBe(0);
    expect(reveal.sample(1960, false, false)).toMatchObject({ preview: 0.325, solid: 0.5 });
    expect(reveal.sample(2120, false, false)).toBeUndefined();
  });

  it("stops requesting frames during a reduced-motion wait and resumes for the fade", () => {
    const reveal = createChaseReveal();
    reveal.begin(0);
    expect(reveal.sample(200, true, true)?.animate).toBe(true);
    expect(reveal.sample(300, true, true)).toEqual({ preview: 0.65, solid: 0, wave: 0, animate: false });
    expect(reveal.sample(3000, false, true)).toMatchObject({ animate: true, wave: 0 });
    reveal.reset();
    expect(reveal.sample(3010, false, true)).toBeUndefined();
  });
});

describe("Chase drawing", () => {
  function failingRenderer() {
    return {
      autoClear: true,
      shadowMap: { enabled: true },
      clearDepth: vi.fn(),
      render() {
        throw new Error("draw failed");
      },
    } as unknown as T.WebGLRenderer;
  }

  it("restores Earth renderer settings even when drawing the spacecraft fails", () => {
    const { earth, pose } = setup();
    const renderer = failingRenderer();
    const chase = createChaseRenderer(earth, vi.fn());
    const view = new T.PerspectiveCamera();
    const options = { kind: "GPS", quality: undefined, zoom: 2, entering: false, reduced: true } as const;

    expect(() => chase.render(renderer, view, pose, options)).toThrow("draw failed");
    expect(renderer.autoClear).toBe(true);
    expect(renderer.shadowMap.enabled).toBe(true);
    expect(view.zoom).toBe(1);
    chase.dispose();
  });

  it("restores the original blending and color writes after a failed fade", () => {
    const scene = new T.Scene();
    const mesh = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial());
    scene.add(mesh);
    const { blending, blendSrc, blendDst, blendAlpha, colorWrite } = mesh.material;
    const draw = () => drawFaded(failingRenderer(), scene, new T.Camera(), mesh, 0.5);

    expect(draw).toThrow("draw failed");
    expect(mesh.material).toMatchObject({ blending, blendSrc, blendDst, blendAlpha, colorWrite });
    mesh.geometry.dispose();
    mesh.material.dispose();
  });
});
