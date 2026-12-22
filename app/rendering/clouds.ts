import * as T from "three";

// Repeating, trilinearly filtered value noise carves three-dimensional detail
// into the large-scale map without requiring a network volume texture.
export function cloudNoise() {
  const n = 48,
    bytes = new Uint8Array(n * n * n);
  let seed = 23213;

  for (let i = 0; i < bytes.length; i++) {
    seed = (seed * 16807) % 2147483647;
    bytes[i] = Math.floor((256 * seed) / 2147483647);
  }

  const volume = new T.Data3DTexture(bytes, n, n, n);
  volume.format = T.RedFormat;
  volume.wrapS = volume.wrapT = volume.wrapR = T.RepeatWrapping;
  volume.minFilter = volume.magFilter = T.LinearFilter;
  volume.needsUpdate = true;
  return volume;
}
