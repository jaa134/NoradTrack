import * as T from "three";
import { afterEach, assert, describe, expect, it, vi } from "vitest";
import { disposeSpacecraft, loadSpacecraft } from "../../app/rendering/chase/assets";
import { models, modelURL } from "../../app/rendering/chase/catalog";
import { createSpacecraftPreview } from "../../app/rendering/chase/previews";
import { readSpacecraft } from "../fixtures/spacecraft";

// Node can decode the actual Meshopt buffers and read embedded blobs. Stand in
// for the browser's pixel decoder so we can also check the lifetime of each map.
class TestBitmap {
  close = vi.fn();

  constructor(readonly source: Blob) {}
}

async function checkDecodedMesh(path: string, bytes: Buffer, indices: number) {
  vi.stubGlobal("self", globalThis);
  vi.stubGlobal("ImageBitmap", TestBitmap);
  vi.stubGlobal("createImageBitmap", async (source: Blob) => new TestBitmap(source));
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(new Uint8Array(bytes)));

  const root = await loadSpacecraft(path, new AbortController().signal);
  const mesh = root.getObjectByProperty("isMesh", true);
  assert(mesh instanceof T.Mesh && mesh.material instanceof T.MeshStandardMaterial);

  const geometry: T.BufferGeometry = mesh.geometry;
  const vertices = geometry.getAttribute("position").count;
  const index = geometry.getIndex();
  assert(index);
  expect(index.count).toBe(indices);
  expect(index.count % 3).toBe(0);
  expect(index.array.every((vertex) => vertex < vertices)).toBe(true);

  for (const attribute of ["normal", "uv", "color"]) {
    expect(geometry.getAttribute(attribute).count).toBe(vertices);
  }

  const { map, normalMap, roughnessMap, metalnessMap } = mesh.material;
  const images = new Set([map?.image, normalMap?.image, roughnessMap?.image]);
  expect(images.size).toBe(3);
  expect(roughnessMap?.image).toBe(metalnessMap?.image);

  disposeSpacecraft(root);

  for (const image of images) {
    assert(image instanceof TestBitmap);
    expect(image.close).toHaveBeenCalledOnce();

    // The WebP container declares the file size minus the eight-byte RIFF header.
    const header = Buffer.from(await image.source.slice(0, 12).arrayBuffer());
    expect(header.toString("ascii", 8, 12)).toBe("WEBP");
    expect(header.readUInt32LE(4) + 8).toBe(image.source.size);
  }
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("spacecraft downloads", () => {
  const path = modelURL("ISS", "compact");

  it("rejects a missing asset before reading the error page as a model", async () => {
    const response = new Response("Not found", { status: 404 });
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(response);

    await expect(loadSpacecraft(path, new AbortController().signal)).rejects.toThrow(path);
    expect(response.bodyUsed).toBe(false);
  });

  it("skips decoding if the selection changes while reading the body", async () => {
    const controller = new AbortController();
    const response = new Response();

    vi.spyOn(response, "arrayBuffer").mockImplementation(async () => {
      controller.abort();
      return new ArrayBuffer(0);
    });

    const request = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(response);

    await expect(loadSpacecraft(path, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(request).toHaveBeenCalledWith(path, { signal: controller.signal });
  });
});

describe.each(models)("%s", (model) => {
  it("aligns the lightweight preview with the detailed model", () => {
    const preview = createSpacecraftPreview(model);
    const bounds = new T.Box3().setFromObject(preview);
    const { asset } = readSpacecraft(modelURL(model, "compact"));

    // The packed positions are relative to the mesh node's scale and translation.
    const node = asset.nodes[0];
    const primitive = asset.meshes[node.mesh].primitives[0];
    const positions = asset.accessors[primitive.attributes.POSITION];
    const scale = new T.Vector3().fromArray(node.scale);
    const translation = new T.Vector3().fromArray(node.translation);

    for (const end of ["min", "max"] as const) {
      const corner = new T.Vector3().fromArray(positions[end]).multiply(scale).add(translation);
      // Allow details such as antenna rods to extend beyond the silhouette.
      expect(bounds[end].distanceTo(corner)).toBeLessThan(1.2);
    }

    disposeSpacecraft(preview);
  });

  it.each([
    ["compact", 2, 65000],
    ["standard", 6, 125000],
    ["high", 10, 250000],
  ] as const)(
    "decodes one self-contained %s mesh within its download and triangle budgets",
    async (tier, mb, faces) => {
      const path = modelURL(model, tier);
      const { bytes, asset, indices } = readSpacecraft(path);
      expect(bytes.length).toBeLessThan(mb * 1_000_000);
      expect(bytes.toString("ascii", 0, 4)).toBe("glTF");
      expect(bytes.readUInt32LE(8)).toBe(bytes.length);

      expect(asset.meshes).toHaveLength(1);
      expect(asset.meshes[0].primitives).toHaveLength(1);

      expect(indices).toBeGreaterThan(0);
      expect(indices / 3).toBeLessThan(faces);
      expect(asset.images).toHaveLength(3);

      for (const image of asset.images) {
        expect(image.mimeType).toBe("image/webp");
        expect(image.bufferView).toBeTypeOf("number");
        expect(image.uri).toBeUndefined();
      }

      await checkDecodedMesh(path, bytes, indices);
    },
  );
});
