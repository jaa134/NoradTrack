uniform sampler2D day;
uniform highp sampler2DArray tiles;
uniform bool hasLocalTiles;
uniform vec2 tileGridSize;
uniform vec2 previousGridSize;

// Both grids share one texture array. A negative ID means the layer
// is unused on this grid. Y holds the tile's fade-in progress.
uniform vec2 tileSlots[TILE_SLOTS];
uniform vec2 previousSlots[TILE_SLOTS];

vec2 slotAt(int index, bool previous) {
  return previous ? previousSlots[index] : tileSlots[index];
}

float neighborOpacity(vec2 tile, float columns, bool previous) {
  // Longitude wraps at the antimeridian. Latitude stops at the poles.
  float id = tile.y * columns + mod(tile.x, columns);

  for (int i = 0; i < TILE_SLOTS; i++) {
    vec2 slot = slotAt(i, previous);
    if (slot.x == id) return slot.y;
  }

  return 0.0;
}

// Only soften edges where neighboring tiles are missing or still fading in.
float edgeOpacity(vec2 tile, vec2 localUV, float footprint, float columns, bool previous) {
  vec2 edge = min(localUV, 1.0 - localUV);
  vec2 fade = smoothstep(vec2(0.0), vec2(0.035 + 0.025 * footprint), edge);

  if (fade.x < 1.0) {
    vec2 neighbor = tile + vec2(sign(localUV.x - 0.5), 0.0);
    fade.x = mix(fade.x, 1.0, neighborOpacity(neighbor, columns, previous));
  }

  if (fade.y < 1.0) {
    vec2 neighbor = tile + vec2(0.0, sign(localUV.y - 0.5));
    fade.y = mix(fade.y, 1.0, neighborOpacity(neighbor, columns, previous));
  }

  return min(fade.x, fade.y);
}

vec4 sampleTile(vec3 uv, vec2 dx, vec2 dy, float footprint) {
  if (footprint <= 1.0) return texture(tiles, uv);

  // A rotated four-point filter reduces shimmer in oblique and medium-orbit views.
  float span = smoothstep(1.0, 2.0, footprint);
  vec3 a = vec3((0.375 * dx + 0.125 * dy) * span, 0.0);
  vec3 b = vec3((0.375 * dy - 0.125 * dx) * span, 0.0);

  return 0.25 * (
    texture(tiles, uv + a) + texture(tiles, uv - a) +
    texture(tiles, uv + b) + texture(tiles, uv - b)
  );
}

vec4 sampleGrid(vec4 base, vec2 uv, vec2 grid, bool previous) {
  vec2 position = vec2(uv.x, 1.0 - uv.y) * grid;
  vec2 dx = dFdx(position);
  vec2 dy = dFdy(position);
  float footprint = max(length(dx), length(dy)) * float(TILE_SIZE);
  float blend = 1.0 - smoothstep(2.0, float(MAX_TEXELS_PER_PIXEL), footprint);
  if (blend <= 0.0) return base;

  vec2 tile = min(floor(position), grid - 1.0);
  float id = tile.y * grid.x + tile.x;
  vec2 localUV = position - tile;

  for (int i = 0; i < TILE_SLOTS; i++) {
    vec2 slot = slotAt(i, previous);
    if (slot.x != id) continue;

    float opacity = slot.y * blend * edgeOpacity(tile, localUV, footprint, grid.x, previous);
    vec4 detail = sampleTile(vec3(localUV, float(i)), dx, dy, footprint);

    // The WebP mask uses 255 for darkness and 127 for full brightness.
    detail.a = (1.0 - detail.a) * (255.0 / 128.0);
    return mix(base, detail, opacity);
  }

  return base;
}

// Both sources return daylight in RGB and night brightness in alpha.
vec4 sampleSurface(vec2 uv) {
  vec4 base = vec4(texture2D(day, uv, -0.35).rgb, texture2D(night, uv, -0.35).r);
  if (!hasLocalTiles) return base;

  if (previousGridSize.x > 0.0) base = sampleGrid(base, uv, previousGridSize, true);
  return sampleGrid(base, uv, tileGridSize, false);
}
