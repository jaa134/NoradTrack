import * as T from "three";
import { tileBudget, tileGrid, tilesOverlap, type TileSpan } from "./grid";

const fadeMs = 360;
const { columns, rows } = tileGrid;

export function createTileSlots() {
  // Each texture layer belongs to at most one grid. Moving the ID and
  // opacity between tables keeps the pixels on the GPU during a zoom.
  const slots = Array.from({ length: tileBudget.high }, () => new T.Vector2(-1, 0));
  const previous = slots.map(() => new T.Vector2(-1, 0));
  const loadedAt = new Array<number>(tileBudget.high).fill(0);
  const uniforms = {
    tileSlots: { value: slots },
    tileGridSize: { value: new T.Vector2(columns, rows) },
    previousSlots: { value: previous },
    previousGridSize: { value: new T.Vector2() },
  };

  let capacity = 0;
  let span: TileSpan = 1;
  let previousSpan: TileSpan | undefined;

  function clear(entries: T.Vector2[]) {
    for (const slot of entries) slot.set(-1, 0);
  }

  function releasePrevious() {
    clear(previous);
    previousSpan = undefined;
    uniforms.previousGridSize.value.set(0, 0);
  }

  function switchGrid(nextSpan: TileSpan) {
    const reversing = nextSpan === previousSpan;
    const visible = slots.some((slot) => slot.y > 0);

    // A fast zoom can skip several levels before the first image arrives.
    // Keep the last visible level while passing through an empty one.
    if (!visible && !reversing) {
      clear(slots);
      return;
    }

    previousSpan = span;
    uniforms.previousGridSize.value.copy(uniforms.tileGridSize.value);

    for (let i = 0; i < capacity; i++) {
      const current = slots[i]!;
      const fallback = previous[i]!;

      if (reversing && fallback.x >= 0) {
        current.set(fallback.x, 1);
        fallback.set(-1, 0);
      } else {
        fallback.copy(current);
        current.set(-1, 0);
      }
    }

    if (!visible) releasePrevious();
  }

  function configure(budget: number, nextSpan: TileSpan) {
    if (capacity !== budget) {
      capacity = budget;
      clear(slots);
      releasePrevious();
    } else if (span !== nextSpan) {
      switchGrid(nextSpan);
    } else {
      return;
    }

    span = nextSpan;
    uniforms.tileGridSize.value.set(columns / span, rows / span);
    loadedAt.fill(0);
  }

  function isLoaded(id: number) {
    return slots.some((slot) => slot.x === id);
  }

  function covers(previousId: number, id: number) {
    return previousSpan !== undefined && tilesOverlap(previousId, previousSpan, id, span);
  }

  function hasFallback(id: number) {
    return previous.some((slot) => slot.y > 0 && covers(slot.x, id));
  }

  function evictionCost(previousId: number, incoming: number, wanted: readonly number[]) {
    if (previousId < 0) return 0;

    // One missing tile outweighs every tile that can finish fading now.
    const gapCost = wanted.length + 1;
    let cost = 0;

    for (const id of wanted) {
      if (!covers(previousId, id)) continue;
      cost += id === incoming || isLoaded(id) ? 1 : gapCost;
    }

    return cost;
  }

  function replacementSlot(incoming: number, wanted: readonly number[]) {
    let candidate = -1;
    let lowestCost = Infinity;

    for (let i = 0; i < capacity; i++) {
      if (wanted.includes(slots[i]!.x)) continue;

      // Protect tiles that still cover a gap, then break ties by age.
      const cost = evictionCost(previous[i]!.x, incoming, wanted);

      if (cost < lowestCost || (cost === lowestCost && loadedAt[i]! < loadedAt[candidate]!)) {
        candidate = i;
        lowestCost = cost;
      }
    }

    return candidate;
  }

  function markLoaded(slot: number, id: number, now: number) {
    slots[slot]!.set(id, 0);
    loadedAt[slot] = now;

    const fallback = previous[slot]!;
    if (fallback.x < 0) return;

    // Finish any fades that relied on the pixels we just overwrote.
    for (const current of slots) {
      if (current.x >= 0 && covers(fallback.x, current.x)) current.y = 1;
    }

    fallback.set(-1, 0);

    // Stop scanning an empty grid in the fragment shader, even if some
    // downloads are still pending or never arrive.
    if (previous.every((entry) => entry.x < 0)) releasePrevious();
  }

  function fadeIn(now: number, reducedMotion: boolean, wanted: readonly number[]) {
    let animating = false;

    for (let i = 0; i < capacity; i++) {
      const slot = slots[i]!;
      if (slot.x < 0 || slot.y === 1) continue;

      slot.y = reducedMotion ? 1 : T.MathUtils.smoothstep(now - loadedAt[i]!, 0, fadeMs);
      if (slot.y < 1) animating = true;
    }

    if (!animating && previousSpan !== undefined && wanted.every(isLoaded)) releasePrevious();

    return animating;
  }

  return {
    uniforms,
    get capacity() {
      return capacity;
    },
    configure,
    isLoaded,
    hasFallback,
    replacementSlot,
    markLoaded,
    fadeIn,
  };
}
