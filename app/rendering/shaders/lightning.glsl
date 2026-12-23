uniform float stormTime;
uniform float stormPixelWidth;
uniform float storms;

const vec2 stormGrid = vec2(80.0, 40.0);

// Seed each storm from its location and time so scrubbing replays the same flashes.
vec3 stormSeed(vec3 key) {
  vec3 p = fract(key * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.xxy + p.yzz) * p.zyx);
}

struct Strike {
  float scale;
  float intensity;
  float duration;
  int echoes;
};

// About 1% exceptional, 9% large, 30% medium and 60% small. Vary
// brightness and duration independently within each size class.
Strike strikeProfile(vec3 traits, float repeatRoll) {
  float intensity = mix(0.82, 1.18, traits.y);
  float duration = mix(0.88, 1.12, traits.z);

  if (traits.x < 0.01) return Strike(1.55, 2.1 * intensity, 1.2 * duration, 2);
  if (traits.x < 0.10) return Strike(1.28, 1.45 * intensity, 1.1 * duration, repeatRoll < 0.35 ? 2 : 1);
  if (traits.x < 0.40) return Strike(1.0, intensity, duration, repeatRoll < 0.45 ? 1 : 0);
  return Strike(0.62, 0.4 * intensity, 0.8 * duration, repeatRoll < 0.1 ? 1 : 0);
}

float flashPulse(float age, float decay) {
  float rise = smoothstep(0.0, 0.07, age);
  return rise * exp(-decay * max(0.0, age - 0.09));
}

// Reuse the branch seed so every point on a bolt gets the same rhythm.
// The last return stroke is shorter and weaker than the first.
float returnStrokes(float age, float decay, int echoes, vec3 seed) {
  if (echoes == 0) return 0.0;

  float first = age - mix(0.17, 0.26, seed.y);
  if (first <= 0.0) return 0.0;

  float light = flashPulse(first, decay);
  if (echoes == 1) return light;

  float last = first - mix(0.15, 0.24, seed.x);
  float strength = mix(0.45, 0.7, seed.z);
  return light + strength * flashPulse(last, decay * 1.25);
}

// Keep a sharp white core at a distance. The surrounding light follows
// each channel and narrows toward the tips of the forks.
vec2 channelLight(float distanceSquared, float width, float pixel) {
  float core = max(0.0022 * width, pixel * (0.32 + 0.18 * width));
  float scatter = 1.6 * core + 0.022 * width;
  vec2 radius = vec2(core, scatter);
  return exp(-distanceSquared / (radius * radius));
}

// Branches start on the parent channel in its curved coordinate system.
vec2 branchPoint(vec2 direction, float bend, float t) {
  vec2 perpendicular = vec2(-direction.y, direction.x);
  return direction * t - perpendicular * (bend * t * (1.0 - t));
}

vec2 forkLight(vec2 point, vec2 direction, float bend, float pixel) {
  float t = clamp(dot(point, direction) / dot(direction, direction), 0.0, 1.0);
  vec2 curve = point - branchPoint(direction, bend, t);
  float fade = 1.0 - smoothstep(0.4, 1.0, t);
  return channelLight(dot(curve, curve), 0.37 + 0.4 * fade, pixel) * fade;
}

vec2 branchesAt(vec2 point, float span, vec3 seed, float pixel, float scale) {
  float side = seed.y < 0.5 ? -1.0 : 1.0;
  vec2 start = point - vec2(span * (0.36 * seed.x - 0.13), 0.0);
  vec2 lead = vec2(0.14 + 0.1 * seed.z, side * (0.13 + 0.09 * seed.x));
  float bend = side * (0.42 + 0.52 * seed.y);
  vec2 branches = forkLight(start, lead, bend, pixel);

  // Small flashes have one or two main forks. Skip the finer splits.
  if (scale < 1.0 && seed.z < 0.45) return branches;

  vec2 split = point + vec2(span * (0.06 + 0.32 * seed.y), 0.0);
  vec2 opposite = vec2(-0.09 - 0.12 * seed.x, -side * (0.1 + 0.14 * seed.z));
  float oppositeBend = side * 0.74;
  branches += forkLight(split, opposite, oppositeBend, pixel) * 0.82;
  if (scale < 1.0) return branches;

  // Grow each offshoot from a point on its parent's curved path.
  vec2 junction = branchPoint(lead, bend, 0.28 + 0.22 * seed.x);
  vec2 tip = vec2(-0.014 - 0.04 * seed.y, side * (0.11 + 0.04 * seed.z));
  branches += forkLight(start - junction, tip, -side * 0.53, pixel) * 0.5;

  vec2 spur = point + vec2(span * (0.33 + 0.15 * seed.z), 0.0);
  vec2 direction = vec2(-0.08 - 0.06 * seed.y, side * (0.08 + 0.06 * seed.x));
  branches += forkLight(spur, direction, side * 0.48, pixel) * (0.18 + 0.55 * seed.z);

  if (scale > 1.0) {
    vec2 fork = branchPoint(opposite, oppositeBend, 0.3 + 0.2 * seed.z);
    vec2 reach = vec2(0.05 + 0.08 * seed.x, -side * (0.1 + 0.07 * seed.y));
    branches += forkLight(split - fork, reach, -side * 0.68, pixel) * 0.55;
  }

  return branches;
}

vec2 channelCoordinates(vec2 offset, float rotation, float overview, out float textureWeight) {
  float angle = rotation * 6.2831853;
  vec2 axis = vec2(cos(angle), sin(angle));
  vec2 local = vec2(dot(offset, axis), dot(offset, vec2(-axis.y, axis.x)));

  // Bend one axis at a time. Keeping the field smooth across each bend
  // prevents tight turns from folding a filament into detached loops.
  vec3 point = vec3(local * vec2(0.23, 0.035), rotation);
  float billow = textureLod(noiseField, point, 0.0).r;
  float detail = textureLod(noiseField, point * 3.7, 0.0).r;
  float fine = textureLod(noiseField, point * 11.3, 0.0).r;
  float ripple = (detail - 0.5) * 0.042 + (fine - 0.5) * 0.016;
  local.y += (billow - 0.5) * 0.108 + ripple * (1.0 - 0.5 * overview);

  vec3 across = vec3(local * vec2(0.13, 1.35), rotation * 3.7);
  float sideways = textureLod(noiseField, across, 0.0).r;
  local.x += (sideways - 0.5) * 0.036;

  textureWeight = 0.33 + 0.52 * billow + 0.51 * detail + 0.49 * sideways;
  return local;
}

vec3 illuminateCloud(vec2 offset, vec3 variation, Strike strike, float age, float overview) {
  float textureWeight;
  vec2 local = channelCoordinates(offset, variation.z, overview, textureWeight);

  // Express a pixel in the same scaled coordinates as the strike.
  // Even the smallest channels need a visible core at globe scale.
  const float cellsPerRadian = stormGrid.y / 3.14159265;
  float cellPixel = cellsPerRadian * stormPixelWidth / gl_FragCoord.w;
  float pixel = min(0.075, cellPixel / strike.scale);

  // A bigger discharge reaches farther without widening the white core.
  float span = mix(0.26, 0.37, variation.x) + 0.04 * overview;
  float taper = 1.0 - smoothstep(0.32, 1.0, abs(local.x) / span);
  float width = (0.46 + 0.66 * taper) / max(1.0, strike.scale);
  vec2 trunk = channelLight(local.y * local.y, width, pixel) * taper;

  vec3 branchSeed = stormSeed(variation);
  vec2 branches = branchesAt(local, span, branchSeed, pixel, strike.scale);

  // Light travels out from the core. Return strokes favor the forks.
  float arrival = age - 0.18 * length(local);
  float decay = mix(12.0, 8.5, overview) / strike.duration;
  float pulse = flashPulse(arrival, decay);
  float echo = returnStrokes(arrival, decay, strike.echoes, branchSeed);
  float trunkPulse = pulse + 0.38 * echo;
  vec2 energy = trunk * trunkPulse + branches * (0.78 * pulse + 0.9 * echo);

  // The main discharge lights a wider patch of cloud. Let that light
  // fall off before the tips so the fine branches stay distinct.
  float spread = mix(0.083, 0.145, overview);
  float halo = exp(-local.y * local.y / (spread * spread)) * taper * taper * trunkPulse;
  halo *= 1.0 + 2.0 * overview;

  vec3 glow = vec3(2.6, 2.65, 3.1) * energy.x
    + vec3(0.20, 0.25, 0.43) * energy.y
    + vec3(0.105, 0.13, 0.235) * halo;

  return glow * textureWeight * strike.intensity * (1.0 + 0.6 * overview);
}

vec3 lightning(vec2 uv, float cover, float daylight) {
  if (storms < 0.5 || daylight >= 0.5 || cover <= 0.32) return vec3(0.0);

  // Follow the modeled wind. The daily satellite composite stays fixed.
  float wind = observed > 0.5 ? 0.0 : drift;
  vec2 grid = vec2(fract(uv.x + wind), uv.y) * stormGrid;
  vec2 cell = floor(grid);

  // Stagger the windows and wrap the index with the UTC clock at midnight.
  const float period = 16.0;
  float localTime = stormTime + period * fract(dot(cell, vec2(0.618, 0.414)));
  float window = mod(floor(localTime / period), 86400.0 / period);

  // Alternate neighboring cells between 16-second windows. Each cell keeps
  // one strike every 32 seconds at its original time and location.
  if (mod(window + cell.x + cell.y, 2.0) >= 1.0) return vec3(0.0);

  vec3 event = stormSeed(vec3(cell, window));
  float age = mod(localTime, period) - event.x * (period - 1.0);
  if (age < 0.0 || age >= 1.0) return vec3(0.0);

  // The next window is idle for this cell. Use its seed for the strike
  // profile without changing when or where the discharge starts.
  vec3 variation = stormSeed(vec3(cell.yx, window + 17.0));
  Strike strike = strikeProfile(stormSeed(vec3(cell, window + 1.0)), variation.y);

  vec2 local = fract(grid) - 0.5;
  vec2 center = (event.yz - 0.5) * 0.42;
  vec2 offset = (local - center) / strike.scale;
  if (dot(offset, offset) > 0.25) return vec3(0.0);

  float overview = smoothstep(1.14, 2.3, length(cameraPosition));
  vec3 glow = illuminateCloud(offset, variation, strike, age, overview);

  float edge = 1.0 - smoothstep(0.36, 0.5, max(abs(local.x), abs(local.y)));
  float density = smoothstep(0.32, mix(0.76, 0.55, overview), cover);
  float night = 1.0 - smoothstep(0.0, 0.5, daylight);

  // Roll off the highlights before blending so the core keeps its detail.
  float fade = 1.0 - smoothstep(0.85, 1.0, age);
  return 1.0 - exp(-glow * density * edge * night * fade);
}
