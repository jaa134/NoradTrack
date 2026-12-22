uniform vec3 magneticNorth;
uniform vec3 sunDirection;
uniform float phase;

attribute vec2 curtain;
flat varying float secondary;

varying vec3 sight;
varying float height;
varying float surge;
varying float wave;
varying float pulse;
varying float thread;
varying float intensity;

// Brightness away from magnetic midnight, before daylight attenuation.
const float minimumSectorStrength = 0.33;

// A surge pushes the oval toward the equator. Shorter folds travel along it.
float ovalRadius(float angle, float offset, float midnightWeight) {
  float bend = angle
    + 0.045 * sin(6.0 * angle - phase)
    + 0.014 * sin(15.0 * angle + 3.0 * phase + offset);

  float curl = sin(19.0 * bend - 3.0 * phase + offset)
    + 0.43 * sin(43.0 * bend + 5.0 * phase);

  float radius = 0.331 + 0.019 * cos(angle) + 0.021 * surge - 0.029 * secondary;
  radius += 0.012 * sin(5.0 * angle + phase + offset) + (0.005 + 0.004 * surge) * curl * midnightWeight;
  return radius - 0.007 * height;
}

// These waves vary along the oval. Evaluating them here keeps the work
// independent of the number of screen pixels covered by the curtains.
void setWaves(float angle) {
  float flow = angle
    + 0.025 * sin(9.0 * angle - 2.0 * phase)
    + 0.012 * sin(21.0 * angle + 3.0 * phase + secondary);

  wave = 0.53 * sin(11.0 * flow - 3.0 * phase + secondary * 4.0)
    + 0.32 * sin(26.0 * flow + 5.0 * phase)
    + 0.15 * sin(54.0 * flow - 9.0 * phase);

  thread = flow
    + 0.004 * sin(61.0 * flow - 8.0 * phase)
    + 0.0015 * sin(153.0 * flow + 17.0 * phase);

  pulse = smoothstep(-0.5, 0.85, wave + 0.22 * surge);
}

float curtainIntensity(vec3 normal, float midnightWeight) {
  float night = 1.0 - smoothstep(-0.33, 0.02, dot(normal, sunDirection));
  float sector = mix(minimumSectorStrength, 1.0, midnightWeight);

  float strength = mix(0.22, 0.96, pulse) * (0.67 + 0.43 * surge);
  strength *= mix(1.0, 0.59 * smoothstep(-0.5, 0.32, wave), secondary);
  return night * sector * strength;
}

void main() {
  vec3 pole = magneticNorth * curtain.x;
  secondary = curtain.y;
  height = uv.y;

  // Measure angle from magnetic midnight to keep the seam on the day side.
  vec3 midnight = normalize(pole * dot(sunDirection, pole) - sunDirection);
  vec3 across = cross(pole, midnight);
  float angle = (uv.x - 0.5) * 6.2831853;
  float midnightWeight = smoothstep(0.49, 0.96, cos(angle));
  float offset = secondary * 2.3;

  surge = smoothstep(-0.55, 0.95,
    sin(3.0 * angle - phase + 0.5) + 0.45 * sin(7.0 * angle + 2.0 * phase + offset));
  setWaves(angle);

  float radius = ovalRadius(angle, offset, midnightWeight);
  vec3 radial = midnight * cos(angle) + across * sin(angle);
  vec3 normal = pole * cos(radius) + radial * sin(radius);

  // The lower fringe starts below 100 km and the red tops reach about 320 km.
  vec3 point = normal * (1.012 + 0.039 * height);
  sight = cameraPosition - point;
  intensity = curtainIntensity(normal, midnightWeight);
  gl_Position = projectionMatrix * viewMatrix * vec4(point, 1.0);
}
