import * as T from "three";

export async function loadSpacecraft(url: string, signal: AbortSignal) {
  const [{ GLTFLoader }, { MeshoptDecoder }, response] = await Promise.all([
    import("three/addons/loaders/GLTFLoader.js"),
    import("three/addons/libs/meshopt_decoder.module.js"),
    fetch(url, { signal }),
  ]);
  if (!response.ok) throw new Error(`Could not load ${url}`);

  const data = await response.arrayBuffer();
  signal.throwIfAborted();

  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene } = await loader.parseAsync(data, "");
  return scene;
}

// GLTFLoader can share a material, a packed map, or a decoded bitmap
// between meshes. Three disposes GPU resources but leaves ImageBitmaps open.
export function disposeSpacecraft(root: T.Object3D) {
  root.removeFromParent();
  const geometries = new Set<T.BufferGeometry>();
  const materials = new Set<T.Material>();
  const textures = new Set<T.Texture>();
  const images = new Set<ImageBitmap>();

  root.traverse((part) => {
    if (!(part instanceof T.Mesh)) return;
    geometries.add(part.geometry);
    if (Array.isArray(part.material)) {
      for (const material of part.material) materials.add(material);
    } else materials.add(part.material);
  });

  for (const geometry of geometries) geometry.dispose();

  for (const material of materials) {
    for (const value of Object.values(material)) {
      if (value instanceof T.Texture) textures.add(value);
    }

    material.dispose();
  }

  for (const texture of textures) {
    if (typeof ImageBitmap !== "undefined" && texture.image instanceof ImageBitmap) images.add(texture.image);
    texture.dispose();
  }

  for (const image of images) image.close();
}
