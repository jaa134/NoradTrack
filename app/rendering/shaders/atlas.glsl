uniform sampler2D atlas;
uniform float technical;

// Red encodes distance to the closest shore or border, positive on land.
// Green and blue store land and line coverage for filtered distant views.
vec3 atlasColor(vec3 field, float footprint, float strokeWidth) {
  float distanceToEdge = (field.r - 0.5) * 4.0;
  float blur = clamp(footprint, 0.12, 1.0) * 0.55;
  float line = 1.0 - smoothstep(strokeWidth - blur, strokeWidth + blur, abs(distanceToEdge));
  vec2 coverage = vec2(smoothstep(-blur, blur, distanceToEdge), line);
  coverage = mix(coverage, field.gb, smoothstep(0.55, 1.0, footprint));

  vec3 ocean = vec3(6.0, 22.0, 37.0);
  vec3 land = vec3(18.0, 64.0, 90.0);
  vec3 stroke = vec3(94.0, 160.0, 181.0);
  return mix(mix(ocean, land, coverage.x), stroke, coverage.y) / 255.0;
}

// The global fallback can be heavily magnified between detailed tiles.
// Scale its stroke to the projected edge so it never becomes a thick band.
vec3 atlasOverview(vec2 uv) {
  vec3 field = texture2D(atlas, uv).rgb;
  vec2 size = vec2(textureSize(atlas, 0));
  vec2 dx = dFdx(uv) * size;
  vec2 dy = dFdy(uv) * size;
  float footprint = max(length(dx), length(dy));
  float width = clamp(3.0 * fwidth(field.r), 0.035, 0.55);

  // A grazing pixel can cover many texels along the view direction but
  // only a fraction of one across it. Soften unresolved strokes at the limb.
  float narrow = abs(dx.x * dy.y - dx.y * dy.x) / max(footprint, 0.00001);
  field.b *= mix(0.22, 1.0, smoothstep(0.15, 0.8, narrow));
  return atlasColor(field, footprint, width);
}

// A 15-degree graticule stays one pixel wide at every zoom level.
vec3 atlasGrid(vec2 uv, vec3 color) {
  vec2 grid = uv * vec2(24.0, 12.0);
  vec2 width = max(fwidth(grid), vec2(0.000001));
  vec2 offset = abs(fract(grid + 0.5) - 0.5) / width;
  vec2 line = (1.0 - smoothstep(0.0, 1.0, offset)) * (1.0 - smoothstep(0.08, 0.25, width));
  return mix(color, vec3(0.47, 0.71, 0.78), 0.23 * max(line.x, line.y));
}
