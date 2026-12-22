// Read across tile boundaries from the global light map. The local sample
// picks out city centers and the wider sample distinguishes clusters from
// isolated lights. Both effects keep the detailed surface tiles intact.
struct CityLights {
  float local;
  float regional;
};

CityLights sampleCityLights(vec2 uv, float level) {
  float local = textureLod(night, uv, level).r;
  float regional = textureLod(night, uv, level + 1.5).r;
  return CityLights(local, regional);
}

float surfaceGlow(vec2 uv, float brightness, float viewDistance) {
  float zoomFade = smoothstep(0.06, 0.30, viewDistance);
  float falloff = 1.0 - smoothstep(0.12, 0.75, brightness);
  if (zoomFade == 0.0 || falloff == 0.0) return 0.0;

  // The halo should keep its apparent size when a sharper map arrives.
  float mapWidth = float(textureSize(night, 0).x);
  float level = log2(max(1.0, 0.0015 * viewDistance * mapWidth));
  CityLights lights = sampleCityLights(uv, level);
  float density = smoothstep(0.04, 0.16, lights.regional);

  return zoomFade * density * falloff * (lights.local + lights.regional) * 0.5;
}

vec3 cloudCityLight(vec2 uv, float daylight, float opacity) {
  float nightWeight = 1.0 - smoothstep(0.0, 0.55, daylight);
  if (nightWeight == 0.0 || opacity == 0.0) return vec3(0.0);

  // Light reaching the clouds comes from a fixed area of ground below
  // them, independent of the camera distance and the current zoom level.
  float mapWidth = float(textureSize(night, 0).x);
  float level = max(0.0, log2(mapWidth / 1536.0));
  CityLights lights = sampleCityLights(uv, level);
  float density = smoothstep(0.018, 0.13, lights.regional);
  float light = mix(lights.local, lights.regional, 0.58) * density;

  // Thick clouds transmit less light to the side visible from space.
  float transmission = 1.0 - 0.76 * opacity * opacity;
  return vec3(0.98, 0.46, 0.14) * light * transmission * nightWeight;
}
