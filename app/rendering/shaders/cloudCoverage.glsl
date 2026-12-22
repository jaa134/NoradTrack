uniform sampler2D weather;
uniform sampler2D observations;
uniform highp sampler3D noiseField;
uniform float observed;
uniform float drift;

const vec2 detailScale = vec2(4.0, 5.0);

vec2 cloudUV(vec3 normal) {
  float longitude = atan(-normal.z, normal.x);
  float latitude = asin(clamp(normal.y, -1.0, 1.0));
  return vec2(0.5 + longitude * 0.159154943, 0.5 + latitude * 0.318309886);
}

// At 180° longitude adjacent pixels jump from U = 1 to U = 0. The shortest
// wrapped distance keeps the texture filter local on both sides of the seam.
vec2 wrappedGradient(vec2 delta) {
  return vec2(delta.x - round(delta.x), delta.y);
}

// Green holds the valid fraction of each sample. Use regional coverage to
// fill gaps between satellite swaths, then blend in the local observation.
float observedCoverage(vec2 uv, vec2 dx, vec2 dy, float modeled, float detail) {
  vec2 region = textureLod(observations, uv, 5.2).rg;
  float nearby = clamp(region.r / max(0.04, region.g), 0.0, 1.0);
  float background = mix(modeled, nearby * (0.67 + 0.53 * detail), smoothstep(0.04, 0.66, region.g));

  vec2 local = textureGrad(observations, uv, dx, dy).rg;
  float fraction = clamp(local.r / max(0.04, local.g), 0.0, 1.0);
  return mix(background, fraction * (0.72 + 0.31 * detail), smoothstep(0.25, 0.95, local.g));
}

float sampleCloudCoverage(vec2 uv) {
  // Take derivatives before repeating the detail map. Both layers and
  // the satellite observations must use the same continuous gradients.
  vec2 dx = wrappedGradient(dFdx(uv));
  vec2 dy = wrappedGradient(dFdy(uv));

  vec2 wind = vec2(drift, 0.0);
  float base = textureGrad(weather, uv + wind, dx, dy).r;

  vec2 detailUV = uv * detailScale + vec2(0.32, 0.126);
  detailUV.y = fract(detailUV.y);
  float detail = textureGrad(weather, detailUV + wind * 5.0, dx * detailScale, dy * detailScale).r;

  float modeled = clamp(base * (0.95 + 0.66 * detail) + 0.1 * detail, 0.0, 1.0);
  if (observed <= 0.5) return modeled;

  return observedCoverage(uv, dx, dy, modeled, detail);
}
