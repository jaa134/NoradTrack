// Sample the existing noise volume in Earth coordinates. The elongated
// patches stay fixed to the water as the camera moves across the dateline.
float waveVariation(vec3 point, float footprint, float frequency) {
  float resolution = 1.0 - smoothstep(0.45, 1.25, footprint * frequency);
  if (resolution == 0.0) return 0.0;

  float sampleValue = textureLod(noiseField, point * frequency, 0.0).r;
  return (sampleValue - 0.5) * resolution;
}

vec3 oceanReflection(vec3 land, vec3 normal, vec3 eye) {
  if (lighting == 0.0) return vec3(0.0);

  vec3 waves = normal * vec3(0.60, 1.85, 0.60);
  float texels = float(textureSize(noiseField, 0).x);
  float footprint = max(length(dFdx(waves)), length(dFdy(waves))) * texels;

  // Even the deepest ocean in the bathymetry map reflects sunlight.
  float water = smoothstep(0.016, 0.070, land.b - land.r) * (1.0 - smoothstep(0.34, 0.55, land.r));
  float sun = dot(normal, sunDirection);
  float strength = water * smoothstep(0.0, 0.12, sun);
  vec3 offset = reflect(-sunDirection, normal) - eye;
  float separationSquared = dot(offset, offset);
  if (strength == 0.0 || separationSquared > 0.40) return vec3(0.0);

  // Wind breaks the broad reflection into rough and calm areas. Fade
  // out each finer band before its ripples become smaller than a pixel.
  float swell = waveVariation(waves, footprint, 2.1);
  float ripples = waveVariation(waves, footprint, 15.0)
    + waveVariation(waves, footprint, 32.0)
    + waveVariation(waves, footprint, 128.0);

  float roughness = 1.0 + 0.33 * swell + 0.26 * ripples;
  float sheen = 0.22 * exp(-18.0 * separationSquared);
  float glint = 0.44 * exp(-82.0 * separationSquared / roughness);
  float sparkle = max(0.18, 1.0 + 0.26 * swell + 0.95 * ripples);

  vec3 sunlight = mix(vec3(1.0, 0.54, 0.25), vec3(1.0, 0.94, 0.80), smoothstep(0.05, 0.55, sun));
  return sunlight * strength * (sheen + glint * sparkle);
}
