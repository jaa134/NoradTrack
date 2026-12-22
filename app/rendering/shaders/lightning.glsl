uniform float stormTime;
uniform float storms;

// Seed each storm from its location and time so scrubbing replays the same flashes.
vec3 stormSeed(vec3 key) {
  vec3 p = fract(key * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.xxy + p.yzz) * p.zyx);
}

float flashPulse(float age) {
  float rise = smoothstep(0.0, 0.07, age);
  return rise * exp(-9.5 * max(0.0, age - 0.09));
}

// Light spreads from a narrow white channel into a wider blue-violet glow.
vec3 scatteredLight(vec2 offset, float overview) {
  float distanceSquared = dot(offset, offset);
  vec2 channel = offset * vec2(13.0, mix(58.0, 22.0, overview));
  float core = exp(-dot(channel, channel));
  float scatter = exp(-distanceSquared * 150.0);
  float halo = exp(-distanceSquared * 34.0);

  return vec3(1.15, 1.14, 1.2) * core
    + vec3(0.50, 0.51, 0.73) * scatter
    + vec3(0.35, 0.39, 0.70) * halo;
}

vec3 illuminateCloud(vec2 offset, vec3 variation, float age) {
  float angle = variation.z * 6.2831853;
  vec2 axis = vec2(cos(angle), sin(angle));
  vec2 local = vec2(dot(offset, axis), dot(offset, vec2(-axis.y, axis.x)));

  // At globe scale the channel can be narrower than a pixel. Spread its
  // light and fade out the finest detail as the camera pulls away.
  float overview = smoothstep(1.14, 2.3, length(cameraPosition));
  local *= mix(1.0, 0.81, overview);

  // Sample the existing cloud noise only during a flash, outside the depth loop.
  vec3 point = vec3(local * 0.15, variation.z);
  float billow = textureLod(noiseField, point, 0.0).r;
  float detail = textureLod(noiseField, point * 3.7, 0.0).r;
  float fine = mix(textureLod(noiseField, point * 11.3, 0.0).r, 0.5, overview);

  local.y += 0.12 * (billow - 0.5) + 0.055 * (detail - 0.5) + 0.015 * (fine - 0.5);
  local.x += 0.06 * (detail - 0.5);
  local *= vec2(0.83, 1.19);

  // Some bursts light a second pocket along the same channel.
  float delay = mix(0.19, 0.39, variation.x);
  float echo = flashPulse(age - delay) * smoothstep(0.4, 1.0, variation.y);
  vec3 glow = scatteredLight(local, overview) * flashPulse(age);
  glow += scatteredLight(local - vec2(0.084, 0.032), overview) * echo * 0.72;

  float strength = mix(0.73, 1.10, variation.x);
  float textureWeight = 0.25 + 0.50 * billow + 0.45 * detail + 0.55 * fine;
  return glow * strength * textureWeight * (1.0 + 0.48 * overview);
}

vec3 lightning(vec2 uv, float cover, float daylight) {
  if (storms < 0.5 || daylight >= 0.5 || cover <= 0.32) return vec3(0.0);

  // Follow the modeled wind. The daily satellite composite stays fixed.
  float wind = observed > 0.5 ? 0.0 : drift;
  vec2 grid = vec2(fract(uv.x + wind), uv.y) * vec2(80.0, 40.0);
  vec2 cell = floor(grid);

  // Stagger the windows and wrap the index with the UTC clock at midnight.
  const float period = 16.0;
  float localTime = stormTime + period * fract(dot(cell, vec2(0.618, 0.414)));
  float window = mod(floor(localTime / period), 86400.0 / period);
  vec3 event = stormSeed(vec3(cell, window));
  float age = mod(localTime, period) - event.x * (period - 1.0);
  if (age < 0.0 || age >= 1.0) return vec3(0.0);

  vec2 local = fract(grid) - 0.5;
  vec2 center = (event.yz - 0.5) * 0.42;
  vec3 variation = stormSeed(vec3(cell.yx, window + 17.0));
  vec3 glow = illuminateCloud(local - center, variation, age);

  float edge = 1.0 - smoothstep(0.36, 0.5, max(abs(local.x), abs(local.y)));
  float density = smoothstep(0.32, 0.76, cover);
  float night = 1.0 - smoothstep(0.0, 0.5, daylight);

  // Roll off the highlights before blending so the core keeps its detail.
  return 1.0 - exp(-glow * density * edge * night);
}
