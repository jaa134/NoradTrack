varying vec2 st;

uniform sampler2D atlas;
uniform sampler2D heightMap;
uniform float relief;
uniform float volume;
uniform float technical;

vec3 terrainNormal(vec3 normal) {
  if (relief == 0.0) return normal;

  vec2 dx = vec2(1.0 / float(textureSize(heightMap, 0).x), 0.0);
  vec2 dy = vec2(0.0, dx.x * 2.0);
  float height = texture2D(heightMap, st).r;
  vec2 slope = vec2(texture2D(heightMap, st + dx).r - height, texture2D(heightMap, st + dy).r - height);

  vec3 east = normalize(vec3(normal.z, 0.0, -normal.x));
  vec3 north = cross(normal, east);
  return normalize(normal - (east * slope.x + north * slope.y) * 0.00037 / dx.x);
}

vec3 daylightColor(vec3 land, vec3 normal, vec3 eye) {
  float incidence = mix(0.7, dot(sunDirection, terrainNormal(normal)), lighting);
  vec3 lit = land * (0.52 + 0.63 * max(0.0, incidence)) + vec3(0.008, 0.025, 0.044);
  return lit + oceanReflection(land, normal, eye);
}

vec3 nightColor(vec3 land, float lights, float dayAmount) {
  if (dayAmount >= 1.0) return vec3(0.0);

  vec3 dark = vec3(0.004, 0.012, 0.028) + land * vec3(0.10, 0.13, 0.19);
  vec3 lightColor = mix(vec3(1.32, 0.70, 0.29), vec3(1.15, 0.90, 0.60), smoothstep(0.1, 1.0, lights));
  vec3 glow = vec3(0.31, 0.145, 0.045) * surfaceGlow(st, lights, length(cameraPosition - world));

  return dark + lights * lightColor + glow;
}

void applyCloudLayer(vec3 normal, float sun, float dayAmount, inout vec3 lit, inout vec3 dark) {
  vec3 shadowPosition = normalize(normal + sunDirection * (0.00149 / max(0.105, sun)));
  float shade = sampleCloudCoverage(cloudUV(shadowPosition));
  lit *= 1.0 - 0.48 * shade * cloudAmount * lighting;

  // Volumetric clouds have their own mesh. Only paint the flat layer here.
  if (volume >= 0.5) return;

  float amount = sampleCloudCoverage(st);
  vec3 vapor = vec3(0.9, 0.94, 1.0) * (0.51 + 0.63 * max(0.0, sun));
  lit = mix(lit, vapor, amount * cloudAmount);

  vec3 nightCloud = vec3(0.07, 0.11, 0.18) + cloudCityLight(st, dayAmount, amount);
  dark = mix(dark, nightCloud, amount * cloudAmount * 0.74);

  // Approximate the cloud top from coverage when there is no volume pass.
  float estimatedHeight = 0.18 + 0.59 * amount;
  float sunlitTops = sunlitTopWeight(estimatedHeight, cloudShadowHeight(sun));
  dark += cloudSunset(sun, sunlitTops) * amount * cloudAmount * atmosphere;

  vec3 flash = lightning(st, amount, dayAmount);
  float opacity = amount * cloudAmount * (0.62 + 0.38 * flash.b);
  dark = mix(dark, vec3(1.0), flash * opacity);
}

vec3 applyAtmosphere(vec3 color, vec3 eye, float rim, float sun, float dayAmount) {
  float thickness = pow(rim, 2.85);
  float facing = pow(max(0.0, dot(-eye, sunDirection)), 32.0) * lighting;
  float dusk = exp(-abs(sun + 0.015) * 11.0) * lighting;
  float air = 1.0 - exp(-2.6 * max(0.0, length(cameraPosition - world)));

  float blue = (0.1 + 0.9 * dayAmount) * (1.0 - 0.83 * dusk);
  vec3 haze = vec3(0.105, 0.375, 0.77) * blue + vec3(0.032, 0.055, 0.14) * dusk;
  vec3 amber = mix(vec3(0.82, 0.22, 0.045), vec3(1.0, 0.64, 0.20), facing);

  color *= 1.0 - thickness * air * 0.43;
  color += haze * thickness * air;
  color += amber * dusk * (0.106 + thickness * (0.36 + 0.68 * facing)) * air;
  color += vec3(0.48, 0.62, 0.68) * pow(rim, 10.0) * blue * air;
  return color;
}

void main() {
  vec3 normal = normalize(world);
  vec3 eye = normalize(cameraPosition - world);
  float rim = 1.0 - clamp(dot(normal, eye), 0.0, 1.0);
  float sun = mix(0.7, dot(sunDirection, normal), lighting);
  float dayAmount = smoothstep(-0.13, 0.105, sun);

  if (technical > 0.5) {
    vec3 mapColor = texture2D(atlas, st).rgb * (0.62 + 0.42 * dayAmount);
    gl_FragColor = vec4(mapColor + vec3(0.08, 0.37, 0.44) * pow(rim, 3.0), 1.0);
    return;
  }

  vec4 surface = sampleSurface(st);
  vec3 lit = daylightColor(surface.rgb, normal, eye);
  vec3 dark = nightColor(surface.rgb, surface.a, dayAmount);

  if (cloudAmount > 0.0) applyCloudLayer(normal, sun, dayAmount, lit, dark);

  vec3 color = mix(dark, lit, dayAmount);
  if (atmosphere > 0.5) color = applyAtmosphere(color, eye, rim, sun, dayAmount);

  gl_FragColor = vec4(color, 1.0);
}
