import * as T from "three";
import { describe, expect, it, vi } from "vitest";
import { disposeSpacecraft } from "../../app/rendering/chase/assets";
import { modelFor } from "../../app/rendering/chase/catalog";
import { createChaseModel } from "../../app/rendering/chase/model";

describe("asynchronous spacecraft replacement", () => {
  const pose = { position: new T.Vector3(0, 1.06, 0), orientation: new T.Quaternion() };

  function setup() {
    const scene = new T.Scene();
    const ready = vi.fn();
    const request = vi.fn();
    const pending = Promise.withResolvers<T.Group>();
    const load = vi.fn((_url: string, _signal: AbortSignal) => pending.promise);
    const clock = { time: 0 };
    const chase = createChaseModel(scene, {
      prepare: ready,
      request,
      load,
      now: () => clock.time,
    });
    const group = new T.Group();
    const mesh = new T.Mesh();
    group.add(mesh);
    const released = vi.spyOn(mesh.geometry, "dispose");

    return { scene, ready, request, chase, pending, load, group, released, clock };
  }

  it("builds a model on demand, reuses it and releases it on replacement", () => {
    const { scene, chase } = setup();
    chase.update(undefined, "ISS");
    expect(scene.children).toHaveLength(0);

    chase.update(pose, "ISS");
    const ship = scene.children[0] as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>;
    const disposeGeometry = vi.spyOn(ship.geometry, "dispose");
    const disposeMaterial = vi.spyOn(ship.material, "dispose");
    const orientation = ship.quaternion.clone();
    expect(ship.position.equals(new T.Vector3())).toBe(true);

    chase.update(undefined, "ISS");
    expect(ship.visible).toBe(false);
    chase.update(pose, "ISS");
    expect(scene.children[0]).toBe(ship);
    expect(ship.visible).toBe(true);
    expect(ship.quaternion.equals(orientation)).toBe(true);

    chase.update(pose, "Hubble");
    expect(scene.children).toHaveLength(1);
    expect(scene.children[0]).not.toBe(ship);
    expect(disposeGeometry).toHaveBeenCalledOnce();
    expect(disposeMaterial).toHaveBeenCalledOnce();
    chase.dispose();
  });

  it("uses the camera move to fetch the station without drawing or building a placeholder", async () => {
    const { scene, request, chase, pending, load, group } = setup();
    chase.update(undefined, "ISS", "compact", true);
    expect(load).toHaveBeenCalledOnce();
    expect(scene.children).toHaveLength(0);

    pending.resolve(group);
    await pending.promise;
    expect(request).toHaveBeenCalledOnce();
    expect(chase.update(pose, "ISS", "compact")).toBe("compact");
    expect(chase.transition(0, false)?.preview).toBe(0);
    expect(scene.children).toEqual([group]);
    chase.dispose();
  });

  it("keeps both meshes aligned only until the dissolve finishes", async () => {
    const { scene, chase, pending, group, clock } = setup();
    chase.update(pose, "ISS", "compact");
    expect(chase.preview).toBeUndefined();

    clock.time = 500;
    chase.update(pose, "ISS", "compact");
    expect(chase.transition(clock.time, false)?.preview).toBe(0.65);
    const preview = chase.preview!;
    const releasePreview = vi.spyOn(preview.geometry, "dispose");

    pending.resolve(group);
    await pending.promise;
    chase.update(pose, "ISS", "compact");
    chase.transition(clock.time + 100, false);
    chase.transition(clock.time + 200, false);
    expect(group.quaternion.equals(preview.quaternion)).toBe(true);
    expect(scene.children).toEqual([preview, group]);

    expect(chase.transition(clock.time + 520, false)).toBeUndefined();
    expect(scene.children).toEqual([group]);
    expect(releasePreview).toHaveBeenCalledOnce();
    chase.dispose();
  });

  it("resumes the preview if the user returns during a pending request", () => {
    const { chase, load } = setup();
    chase.update(pose, "ISS", "standard");
    chase.update(undefined, "ISS", "standard");
    chase.update(pose, "ISS", "standard");
    expect(chase.transition(500, false)?.preview).toBe(0.65);
    expect(load).toHaveBeenCalledOnce();
    chase.update(pose, "ISS");
    expect(chase.transition(600, false)).toBeUndefined();
    expect(load.mock.calls[0]![1].aborted).toBe(true);
    chase.dispose();
  });

  it("keeps a single model for repeated Chase visits and releases it for Light graphics", async () => {
    const { scene, ready, chase, pending, load, group, released } = setup();
    chase.update(undefined, "ISS", "compact");
    expect(load).not.toHaveBeenCalled();

    chase.update(pose, "ISS", "compact");
    expect(scene.children).toHaveLength(0);
    pending.resolve(group);
    await pending.promise;

    expect(ready).toHaveBeenCalledOnce();
    chase.transition(0, false);
    expect(scene.children).toEqual([group]);
    chase.update(undefined, "ISS", "compact");
    expect(chase.update(pose, "ISS", "compact")).toBe("compact");
    expect(load).toHaveBeenCalledOnce();

    chase.update(pose, "ISS");
    expect(scene.children[0]).toBeInstanceOf(T.Mesh);
    expect(released).toHaveBeenCalledOnce();
    chase.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it.each(["switch", "dispose"] as const)("discards a late parse after %s", async (action) => {
    const { scene, ready, chase, pending, load, group, released } = setup();
    chase.update(pose, "ISS", "standard");
    if (action === "switch") chase.update(pose, "Generic");
    else chase.dispose();

    expect(load.mock.calls[0]![1].aborted).toBe(true);
    pending.resolve(group);
    await pending.promise;
    expect(scene.children).not.toContain(group);
    expect(ready).not.toHaveBeenCalled();
    expect(released).toHaveBeenCalledOnce();
    if (action === "switch") chase.dispose();
  });

  it("shares one model when moving between members of a constellation", async () => {
    const { chase, load, pending, group } = setup();
    chase.update(pose, modelFor(44057, "ONEWEB-0012"), "standard");
    pending.resolve(group);
    await pending.promise;

    chase.update(pose, modelFor(44058, "ONEWEB-0010"), "standard");
    expect(load).toHaveBeenCalledOnce();
    expect(chase.detail).toBe(group);
    chase.dispose();
  });

  it("keeps only the latest selection if an earlier model finishes decoding last", async () => {
    const { scene, ready, chase, pending, load, group, released, request } = setup();
    const hubble = new T.Group();

    chase.update(pose, "ISS", "standard");
    load.mockResolvedValueOnce(hubble);
    chase.update(pose, "Hubble", "standard");
    await Promise.resolve();
    expect(load.mock.calls[0]![1].aborted).toBe(true);

    pending.resolve(group);
    await pending.promise;
    expect(released).toHaveBeenCalledOnce();
    expect(ready).toHaveBeenCalledExactlyOnceWith(hubble);
    expect(request).toHaveBeenCalledOnce();
    expect(scene.children).toEqual([hubble]);
    chase.dispose();
  });

  it("keeps the preview visible across a quality change while loading", () => {
    const { chase, clock, load } = setup();
    chase.update(pose, "GPS", "compact");
    clock.time = 400;
    chase.update(pose, "GPS", "compact");
    const preview = chase.preview;
    expect(preview).toBeDefined();
    expect(chase.transition(clock.time, false)?.preview).toBe(0.65);

    chase.update(pose, "GPS", "standard");
    expect(chase.preview).toBe(preview);
    expect(chase.transition(clock.time, false)?.preview).toBe(0.65);
    expect(load.mock.calls[0]![1].aborted).toBe(true);
    expect(load.mock.calls[1]![0]).toBe("/models/gps-standard.glb");
    chase.dispose();
  });

  it("replaces the old quality exactly once and keeps only the new mesh in the scene", async () => {
    const { chase, scene, pending, group, load, released } = setup();
    chase.update(pose, "GPS", "compact");
    pending.resolve(group);
    await pending.promise;

    const high = Promise.withResolvers<T.Group>();
    load.mockReturnValueOnce(high.promise);
    expect(chase.update(pose, "GPS", "high")).toBe("compact");
    expect(scene.children).toEqual([group]);
    expect(released).not.toHaveBeenCalled();

    const replacement = new T.Group();
    high.resolve(replacement);
    await high.promise;
    expect(chase.update(pose, "GPS", "high")).toBe("high");
    expect(scene.children).toEqual([replacement]);
    expect(load).toHaveBeenCalledTimes(2);
    expect(released).toHaveBeenCalledOnce();
    chase.dispose();
  });

  it("discards a decoded upgrade that fails during preparation and keeps the working model", async () => {
    const { chase, scene, pending, group, ready, load, released } = setup();
    const current = new T.Group();
    load.mockResolvedValueOnce(current);
    chase.update(pose, "GPS", "compact");
    await Promise.resolve();

    ready.mockImplementationOnce(() => {
      throw new Error("material setup failed");
    });

    chase.update(pose, "GPS", "high");
    pending.resolve(group);
    await pending.promise;

    expect(released).toHaveBeenCalledOnce();
    expect(scene.children).toEqual([current]);
    expect(chase.update(pose, "GPS", "high")).toBe("compact");
    expect(load).toHaveBeenCalledTimes(2);
    chase.dispose();
  });

  it("cancels an upgrade when returning to the loaded quality without downloading it again", async () => {
    const { chase, pending, group, load, released } = setup();
    chase.update(pose, "GPS", "compact");
    pending.resolve(group);
    await pending.promise;

    const high = Promise.withResolvers<T.Group>();
    load.mockReturnValueOnce(high.promise);
    expect(chase.update(pose, "GPS", "high")).toBe("compact");
    expect(chase.update(pose, "GPS", "compact")).toBe("compact");
    expect(load).toHaveBeenCalledTimes(2);
    expect(load.mock.calls[1]![1].aborted).toBe(true);

    high.resolve(new T.Group());
    await high.promise;
    expect(chase.detail).toBe(group);
    expect(released).not.toHaveBeenCalled();
    chase.dispose();
  });

  it("keeps the loaded model and its shadow resolution when an upgrade fails", async () => {
    const { chase, pending, group, load } = setup();
    chase.update(pose, "Hubble", "standard");
    pending.resolve(group);
    await pending.promise;

    load.mockRejectedValueOnce(new Error("offline"));
    expect(chase.update(pose, "Hubble", "high")).toBe("standard");
    await Promise.resolve();
    expect(chase.update(pose, "Hubble", "high")).toBe("standard");
    expect(chase.detail).toBe(group);
    expect(load).toHaveBeenCalledTimes(2);
    chase.dispose();
  });

  it("defers a change of quality while the camera is away", () => {
    const { chase, load } = setup();
    chase.update(pose, "ISS", "compact");
    chase.update(undefined, "ISS", "high");
    expect(load.mock.calls[0]![1].aborted).toBe(true);
    expect(load).toHaveBeenCalledOnce();

    chase.update(pose, "ISS", "high");
    expect(load.mock.calls[1]![0]).toBe("/models/iss-high.glb");
    chase.dispose();
  });

  it("does not retry a failed load every frame", async () => {
    const { scene, chase, load, pending, request } = setup();
    chase.update(pose, "ISS", "compact");
    pending.reject(new Error("offline"));
    await expect(pending.promise).rejects.toThrow("offline");
    expect(request).toHaveBeenCalledOnce();

    for (let i = 0; i < 20; i++) chase.update(pose, "ISS", "compact");
    expect(load).toHaveBeenCalledOnce();
    expect(scene.children[0]).toBeInstanceOf(T.Mesh);
    chase.dispose();
  });

  it("releases shared geometry, materials and packed textures exactly once", () => {
    const map = new T.Texture();
    const material = new T.MeshStandardMaterial({ metalnessMap: map, roughnessMap: map });
    const geometry = new T.BoxGeometry();
    const resources = [geometry, material, map].map((resource) => vi.spyOn(resource, "dispose"));

    const group = new T.Group();
    group.add(new T.Mesh(geometry, material), new T.Mesh(geometry, [material]));
    disposeSpacecraft(group);

    for (const dispose of resources) expect(dispose).toHaveBeenCalledOnce();
  });
});
