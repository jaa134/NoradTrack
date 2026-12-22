import { MathUtils } from "three";
import { horizonKey, horizonSpan, tileGrid, tileIndex } from "./grid";
import { centerFirstSamples, type SurfaceHit } from "./projection";

interface Candidate {
  id: number;
  score: number;
  coverage: number;
  parent?: Candidate;
}

// A wider tile supplies most of the detail for the area it covers. A native
// tile is still worth the upgrade, especially across a large foreground.
const overviewWeight = 0.9;
const horizonScale = horizonSpan * tileGrid.horizonAnisotropy;

// A shallow horizon occupies only a few rows. Include the edges and
// ignore candidates contributing less than half a sample after fading.
const rideSamples = centerFirstSamples(10);
const minimumCoverage = 0.5;

function tileOpacity(footprint: number) {
  return 1 - MathUtils.smoothstep(footprint, tileGrid.fadeStartTexelsPerPixel, tileGrid.maxTexelsPerPixel);
}

function highestScore(candidates: Map<number, Candidate>) {
  let best: Candidate | undefined;

  for (const tile of candidates.values()) {
    if (!best || tile.score > best.score) best = tile;
  }

  return best;
}

function chooseTiles(candidates: Map<number, Candidate>, budget: number, center?: Candidate) {
  const ids: number[] = [];

  // Prefer the center, then the biggest improvement to what is already visible.
  let best = center ?? highestScore(candidates);

  while (best && best.score > 0 && ids.length < budget) {
    ids.push(best.id);
    candidates.delete(best.id);

    // Every native tile fits inside exactly one overview. Count shared
    // coverage only once, whichever resolution won the slot first.
    if (best.parent) {
      best.parent.score -= best.score * overviewWeight;
    } else {
      for (const tile of candidates.values()) {
        if (tile.parent === best) tile.score *= 1 - overviewWeight;
      }
    }

    best = highestScore(candidates);
  }

  return ids;
}

export function selectRideTiles(budget: number, probe: (x: number, y: number) => SurfaceHit | undefined) {
  const candidates = new Map<number, Candidate>();
  let center: Candidate | undefined;
  let nativeCount = 0;

  function candidate(id: number, parent?: Candidate) {
    let tile = candidates.get(id);

    if (!tile) {
      if (parent) nativeCount++;
      tile = { id, parent, score: 0, coverage: 0 };
      candidates.set(id, tile);
    }

    return tile;
  }

  for (const { x, y } of rideSamples) {
    const hit = probe(x, y);
    if (!hit) continue;

    const { longitude, latitude, footprint } = hit;
    const opacity = tileOpacity(footprint);
    const horizonOpacity = tileOpacity(footprint / horizonScale);
    const parent = candidate(horizonKey(tileIndex(longitude, latitude, horizonSpan)));

    parent.score += horizonOpacity * overviewWeight;
    parent.coverage += (1 - opacity) * horizonOpacity;

    if (opacity > 0) {
      const tile = candidate(tileIndex(longitude, latitude), parent);
      tile.score += opacity;
      tile.coverage += opacity;
      if (x === 0 && y === 0) center = tile;
    }
  }

  // When the foreground exceeds the budget, an overview can cover several
  // missing tiles even in a straight-down view with no distance fading.
  for (const [id, tile] of candidates) {
    const needsOverview = !tile.parent && nativeCount > budget && tile.score >= minimumCoverage;
    if (tile !== center && !needsOverview && tile.coverage < minimumCoverage) candidates.delete(id);
  }

  return chooseTiles(candidates, budget, center);
}
