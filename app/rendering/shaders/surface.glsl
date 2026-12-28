uniform sampler2D day;
uniform sampler2D baseDay;
uniform sampler2D baseNight;
uniform float dayBlend;
uniform float nightBlend;
uniform highp sampler2DArray tiles;
uniform highp sampler2DArray previousTiles;
uniform bool hasLocalTiles;
uniform int tileCapacity;
uniform float horizonSpan;
uniform vec2 tileGridSize;
uniform vec2 previousGridSize;

// X is the tile ID (-1 for unused). Y holds its fade-in progress.
// A nonnegative saved layer replaces an overwritten slot on the previous grid.
uniform float savedLayers[TILE_SLOTS];
uniform vec2 tileSlots[TILE_SLOTS];
uniform vec2 previousSlots[TILE_SLOTS];

// Ride stores the wider horizon tiles after the native IDs in the same
// slot table. The previous zoom level has its own table during transitions.
struct TileGrid {
  vec2 size;
  float firstId;
  bool previous;
};

vec2 slotAt(int index, TileGrid grid) {
  return grid.previous ? previousSlots[index] : tileSlots[index];
}

float neighborOpacity(vec2 tile, TileGrid grid) {
  // Longitude wraps at the antimeridian. Latitude stops at the poles.
  if (tile.y < 0.0 || tile.y >= grid.size.y) return 0.0;
  float id = grid.firstId + tile.y * grid.size.x + mod(tile.x, grid.size.x);

  for (int i = 0; i < tileCapacity; i++) {
    vec2 slot = slotAt(i, grid);
    if (slot.x == id) return slot.y;
  }

  return 0.0;
}

// Only soften edges where neighboring tiles are missing or still fading in.
float tileOpacity(vec2 tile, vec2 localUV, float footprint, TileGrid grid, float opacity) {
  // Native Ride tiles blend into a sharper underlay. A narrower transition
  // keeps the foreground crisp when a neighbor does not fit on a phone.
  float width = 0.035 + 0.025 * footprint;
  if (horizonSpan > 0.0 && grid.firstId == 0.0 && !grid.previous) width *= 0.4;

  vec2 edge = min(localUV, 1.0 - localUV);
  vec2 fade = smoothstep(vec2(0.0), vec2(width), edge);
  vec2 weight = vec2(opacity);

  // Both sides meet at the lower opacity. Multiplying two fades creates a
  // dark or blurry seam even when the tiles arrive in the same frame.
  if (fade.x < 1.0) {
    vec2 neighbor = tile + vec2(sign(localUV.x - 0.5), 0.0);
    weight.x = mix(min(opacity, neighborOpacity(neighbor, grid)), opacity, fade.x);
  }

  if (fade.y < 1.0) {
    vec2 neighbor = tile + vec2(0.0, sign(localUV.y - 0.5));
    weight.y = mix(min(opacity, neighborOpacity(neighbor, grid)), opacity, fade.y);
  }

  return min(weight.x, weight.y);
}

// Near the limb a pixel spans a long strip of ground. Average along
// that strip to keep adjacent lights separate across the horizon.
vec4 sampleHorizon(highp sampler2DArray images, vec3 uv, vec2 dx, vec2 dy) {
  const int taps = 8;
  vec3 axis = vec3(dot(dx, dx) >= dot(dy, dy) ? dx : dy, 0.0);
  vec4 total = vec4(0.0);

  for (int i = 0; i < taps; i++) {
    float offset = (float(i) + 0.5) / float(taps) - 0.5;
    total += texture(images, uv + axis * offset);
  }

  return total / float(taps);
}

vec4 sampleTile(highp sampler2DArray images, vec3 uv, vec2 dx, vec2 dy, float footprint, bool horizon) {
  if (footprint <= 1.0) return texture(images, uv);
  if (horizon && footprint > 6.0) return sampleHorizon(images, uv, dx, dy);

  // A rotated four-point filter reduces shimmer in oblique and medium-orbit views.
  float span = smoothstep(1.0, 2.0, footprint);
  vec3 a = vec3((0.375 * dx + 0.125 * dy) * span, 0.0);
  vec3 b = vec3((0.375 * dy - 0.125 * dx) * span, 0.0);

  return 0.25 * (
    texture(images, uv + a) + texture(images, uv - a) +
    texture(images, uv + b) + texture(images, uv - b)
  );
}

struct TileSample {
  vec4 color;
  float opacity;
};

const TileSample emptyTile = TileSample(vec4(0.0), 0.0);

TileSample sampleGrid(vec2 uv, mat2 gradients, TileGrid grid) {
  vec2 position = uv * grid.size;
  vec2 dx = gradients[0] * grid.size;
  vec2 dy = gradients[1] * grid.size;
  float footprint = max(length(dx), length(dy)) * float(TILE_SIZE);

  // Area divided by the long edge gives the width of the pixel footprint.
  // Keep detail across that width while bounding the stretch we can filter.
  bool horizon = grid.firstId > 0.0;
  float density = footprint;
  if (horizon) {
    float area = abs(dx.x * dy.y - dx.y * dy.x) * float(TILE_SIZE * TILE_SIZE);
    float width = area / max(footprint, 0.001);
    density = max(width, footprint / float(HORIZON_ANISOTROPY));
  }

  float blend = 1.0 - smoothstep(float(FADE_START_TEXELS_PER_PIXEL), float(MAX_TEXELS_PER_PIXEL), density);
  if (blend <= 0.0) return emptyTile;

  vec2 tile = min(floor(position), grid.size - 1.0);
  float id = grid.firstId + tile.y * grid.size.x + tile.x;
  vec2 localUV = position - tile;

  for (int i = 0; i < tileCapacity; i++) {
    vec2 slot = slotAt(i, grid);
    if (slot.x != id) continue;

    float opacity = blend * tileOpacity(tile, localUV, density, grid, slot.y);

    // Atlas includes both endpoints of each interval. Sample the shared
    // edge at its texel center so adjacent tiles draw a continuous line.
    if (technical > 0.5) localUV += (0.5 - localUV) / float(TILE_SIZE);
    vec4 detail;
    if (grid.previous && savedLayers[i] >= 0.0) {
      detail = sampleTile(previousTiles, vec3(localUV, savedLayers[i]), dx, dy, footprint, false);
    } else {
      detail = sampleTile(tiles, vec3(localUV, float(i)), dx, dy, footprint, horizon);
    }

    if (technical > 0.5) {
      detail.rgb = atlasColor(detail.rgb, footprint, 0.60);
    } else {
      // The WebP mask uses 255 for darkness and 127 for full brightness.
      detail.a = (1.0 - detail.a) * (255.0 / 128.0);
    }
    return TileSample(detail, opacity);
  }

  return emptyTile;
}

vec4 sampleSurface(vec2 uv) {
  vec2 coords = vec2(uv.x, 1.0 - uv.y);
  mat2 gradients = mat2(dFdx(coords), dFdy(coords));
  vec4 base;

  if (technical > 0.5) {
    base = vec4(atlasOverview(uv), 1.0);
  } else {
    base = vec4(texture2D(day, uv, -0.35).rgb, texture2D(night, uv, -0.35).r);
    if (dayBlend < 1.0) base.rgb = mix(texture2D(baseDay, uv, -0.35).rgb, base.rgb, dayBlend);
    if (nightBlend < 1.0) base.a = mix(texture2D(baseNight, uv, -0.35).r, base.a, nightBlend);
  }

  if (!hasLocalTiles) return base;

  TileSample detail = sampleGrid(coords, gradients, TileGrid(tileGridSize, 0.0, false));
  if (detail.opacity >= 1.0) return detail.color;

  if (previousGridSize.x > 0.0) {
    TileSample previous = sampleGrid(coords, gradients, TileGrid(previousGridSize, 0.0, true));
    base = mix(base, previous.color, previous.opacity);
  }

  if (horizonSpan > 0.0) {
    float nativeCount = tileGridSize.x * tileGridSize.y;
    TileGrid grid = TileGrid(tileGridSize / horizonSpan, nativeCount, false);
    TileSample horizon = sampleGrid(coords, gradients, grid);
    base = mix(base, horizon.color, horizon.opacity);
  }

  return mix(base, detail.color, detail.opacity);
}
