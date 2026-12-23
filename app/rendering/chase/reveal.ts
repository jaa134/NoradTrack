import { MathUtils } from "three";

export interface RevealFrame {
  preview: number;
  solid: number;
  wave: number;
  animate: boolean;
}

const delayMs = 150;
const appearMs = 125;
const dissolveMs = 320;
const directFadeMs = 155;

// Use the display clock. Pausing or rewinding the orbit must never strand the
// spacecraft halfway through a download or reverse the loading effect.
export function createChaseReveal() {
  let started: number | undefined;
  let fadeStart: number | undefined;
  let primed = false;
  let opacity = 0;

  function reset() {
    started = undefined;
    fadeStart = undefined;
    primed = false;
    opacity = 0;
  }

  function begin(now: number) {
    reset();
    started = now;
  }

  // Avoid building a temporary mesh for downloads that finish quickly.
  function previewDue(now: number) {
    return started !== undefined && now - started >= delayMs;
  }

  function sample(now: number, loading: boolean, reduced: boolean): RevealFrame | undefined {
    if (started === undefined) return;

    const elapsed = now - started;
    const wave = reduced ? 0 : elapsed / 1000;

    if (loading) {
      opacity = MathUtils.smoothstep(elapsed, delayMs, delayMs + appearMs) * 0.65;

      return {
        preview: opacity,
        solid: 0,
        wave,
        animate: !reduced || elapsed < delayMs + appearMs,
      };
    }

    // The first invisible draw uploads textures and compiles the shader.
    // Start timing on the following frame so setup cannot consume the fade.
    if (!primed) {
      primed = true;
      return { preview: opacity, solid: 0, wave, animate: true };
    }

    fadeStart ??= now;
    const duration = opacity > 0 ? dissolveMs : directFadeMs;
    const mix = MathUtils.smoothstep(now - fadeStart, 0, duration);

    if (mix === 1) {
      reset();
      return;
    }

    return {
      preview: opacity * (1 - mix),
      solid: mix,
      wave,
      animate: true,
    };
  }

  return { begin, previewDue, sample, reset };
}
