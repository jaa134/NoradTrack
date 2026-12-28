import { MathUtils } from "three";

export const imageryFadeMs = 480;

// Start on the first draw. Decoding other images or moving the camera can
// delay that frame long enough to skip a fade timed from the download.
export function createImageryFade() {
  let start: number | undefined;

  function reset() {
    start = undefined;
  }

  function opacity(now: number, reducedMotion: boolean) {
    if (reducedMotion) return 1;
    start ??= now;
    return MathUtils.smoothstep(now - start, 0, imageryFadeMs);
  }

  return { reset, opacity };
}
