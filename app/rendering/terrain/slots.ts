import * as T from "three";
import { createImageryFade } from "./fade";
import {
  horizonKey,
  horizonSpan,
  isHorizonTile,
  keyOnGrid,
  maxTileSlots,
  tileAddress,
  tileGrid,
  tilesOverlap,
  type TileSpan,
} from "./grid";

const { columns, rows } = tileGrid;

interface OverviewStorage {
  hasCopy(slot: number): boolean;
  save(slot: number, remaining: number): void;
  restore(slot: number): void;
  release(): void;
}

function createSlotTable() {
  const slots = Array.from({ length: maxTileSlots }, () => new T.Vector2(-1, 0));
  const fades = slots.map(() => createImageryFade());

  function clear() {
    for (const slot of slots) slot.set(-1, 0);
  }

  function advance(now: number, reducedMotion: boolean, capacity: number) {
    let animating = false;

    for (let i = 0; i < capacity; i++) {
      const slot = slots[i]!;
      if (slot.x < 0 || slot.y === 1) continue;

      slot.y = fades[i]!.opacity(now, reducedMotion);
      if (slot.y < 1) animating = true;
    }

    return animating;
  }

  return { slots, fades, clear, advance };
}

type SlotTable = ReturnType<typeof createSlotTable>;

// Keep the existing texture layer and its fade clock when an image changes grids.
function moveSlot(index: number, from: SlotTable, to: SlotTable) {
  to.slots[index]!.copy(from.slots[index]!);
  from.slots[index]!.set(-1, 0);

  const fade = from.fades[index]!;
  from.fades[index] = to.fades[index]!;
  to.fades[index] = fade;
}

export function createTileSlots(overview: OverviewStorage) {
  const active = createSlotTable();
  const previous = createSlotTable();
  const loadedAt = new Array<number>(maxTileSlots).fill(0);
  const capacity = { value: 0 };

  const uniforms = {
    tileCapacity: capacity,
    tileSlots: { value: active.slots },
    tileGridSize: { value: new T.Vector2(columns, rows) },
    previousSlots: { value: previous.slots },
    previousGridSize: { value: new T.Vector2() },
  };

  let span: TileSpan = 1;
  let previousSpan: TileSpan | undefined;

  function releasePrevious() {
    overview.release();
    previous.clear();
    previousSpan = undefined;
    uniforms.previousGridSize.value.set(0, 0);
  }

  function releaseIfEmpty() {
    if (previous.slots.every((entry) => entry.x < 0)) releasePrevious();
  }

  function retainSharedTiles(nextSpan: TileSpan, wanted: readonly number[]) {
    for (const slot of active.slots) {
      if (slot.x < 0) continue;
      const key = keyOnGrid(slot.x, span, nextSpan);
      if (key !== undefined && wanted.includes(key)) slot.x = key;
      else slot.set(-1, 0);
    }
  }

  function switchGrid(nextSpan: TileSpan, wanted: readonly number[]) {
    const reversing = nextSpan === previousSpan;
    const visible = active.slots.some((slot) => slot.y > 0);

    // Keep the last visible level during a fast zoom. A decoded tile can
    // still be shared with Ride before its first visible frame.
    if (!visible && !reversing) return retainSharedTiles(nextSpan, wanted);

    previousSpan = span;
    uniforms.previousGridSize.value.copy(uniforms.tileGridSize.value);

    for (let i = 0; i < capacity.value; i++) {
      const current = active.slots[i]!;
      const fallback = previous.slots[i]!;

      if (reversing && fallback.x >= 0) {
        overview.restore(i);
        moveSlot(i, previous, active);
      } else if (isHorizonTile(current.x)) {
        // Only the native grid can become the previous zoom level. Keep
        // shared overviews in place if the new Globe grid can use them.
        const key = keyOnGrid(current.x, span, nextSpan);
        if (key === undefined) current.set(-1, 0);
        else current.x = key;
        fallback.set(-1, 0);
      } else moveSlot(i, active, previous);
    }

    if (!visible || previous.slots.every((entry) => entry.x < 0)) releasePrevious();
    else overview.release();
  }

  function reuseOverviews(wanted: readonly number[]) {
    if (span !== 1 || previousSpan !== horizonSpan) return;

    for (let i = 0; i < capacity.value; i++) {
      const fallback = previous.slots[i]!;
      if (fallback.x < 0 || overview.hasCopy(i)) continue;

      const key = horizonKey(fallback.x);
      if (!wanted.includes(key)) continue;

      moveSlot(i, previous, active);
      active.slots[i]!.x = key;
    }

    releaseIfEmpty();
  }

  function configure(budget: number, nextSpan: TileSpan, wanted: readonly number[]) {
    if (capacity.value !== budget || span !== nextSpan) {
      if (capacity.value !== budget) {
        capacity.value = budget;
        active.clear();
        releasePrevious();
      } else {
        switchGrid(nextSpan, wanted);
      }

      span = nextSpan;
      uniforms.tileGridSize.value.set(columns / span, rows / span);
      loadedAt.fill(0);
    }

    reuseOverviews(wanted);
  }

  function isLoaded(id: number) {
    return active.slots.some((slot) => slot.x === id);
  }

  function covers(previousId: number, id: number) {
    if (previousSpan === undefined) return false;
    const next = tileAddress(id, span);
    return tilesOverlap(previousId, previousSpan, next.id, next.span);
  }

  function hasFallback(id: number) {
    return previous.slots.some((slot) => slot.y > 0 && covers(slot.x, id));
  }

  function evictionCost(previousId: number, incoming: number, wanted: readonly number[]) {
    if (previousId < 0) return 0;

    // Favor a tile already covered by its replacement over a gap.
    const gapCost = wanted.length + 1;
    let cost = 0;

    for (const id of wanted) {
      if (!covers(previousId, id)) continue;
      const current = active.slots.find((slot) => slot.x === id);
      if (current?.y === 1) continue;
      cost += current || id === incoming ? 1 : gapCost;
    }

    return cost;
  }

  function replacementSlot(incoming: number, wanted: readonly number[]) {
    let candidate = -1;
    let lowestCost = Infinity;

    for (let i = 0; i < capacity.value; i++) {
      if (wanted.includes(active.slots[i]!.x)) continue;

      // Protect tiles that still cover a gap, then break ties by age.
      const cost = overview.hasCopy(i) ? 0 : evictionCost(previous.slots[i]!.x, incoming, wanted);

      if (cost < lowestCost || (cost === lowestCost && loadedAt[i]! < loadedAt[candidate]!)) {
        candidate = i;
        lowestCost = cost;
      }
    }

    return candidate;
  }

  function markLoaded(slot: number, id: number, now: number, wanted: readonly number[], reducedMotion: boolean) {
    const fallback = previous.slots[slot]!;

    if (fallback.x >= 0 && !overview.hasCopy(slot)) {
      if (!reducedMotion && fallback.y > 0 && evictionCost(fallback.x, id, wanted) > 0) {
        const remaining = wanted.filter((key) => !isLoaded(key)).length;
        overview.save(slot, remaining);
      } else {
        fallback.set(-1, 0);
        releaseIfEmpty();
      }
    }

    active.slots[slot]!.set(id, 0);
    loadedAt[slot] = now;
    active.fades[slot]!.reset();
  }

  function fadeIn(now: number, reducedMotion: boolean, wanted: readonly number[]) {
    const animating = active.advance(now, reducedMotion, capacity.value);
    if (previousSpan === undefined) return animating;

    // A missing tile should only keep the old grid alive if it covers the gap.
    if (!animating && !wanted.some((id) => !isLoaded(id) && hasFallback(id))) {
      releasePrevious();
      return false;
    }

    return previous.advance(now, reducedMotion, capacity.value) || animating;
  }

  return {
    uniforms,
    get capacity() {
      return capacity.value;
    },
    configure,
    isLoaded,
    hasFallback,
    replacementSlot,
    markLoaded,
    fadeIn,
  };
}
