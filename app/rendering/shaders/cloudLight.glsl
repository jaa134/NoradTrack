// Both cloud paths measure height from zero at the base to one at the top.
const float cloudDepth = CLOUD_TOP_RADIUS - CLOUD_BASE_RADIUS;

float cloudShadowHeight(float incidence) {
  // For a grazing ray, the height needed to clear Earth is approximately
  // half the squared sine of the Sun's depression below the horizon.
  float depression = max(0.0, -incidence);
  float altitude = 0.5 * depression * depression;
  return (altitude - (CLOUD_BASE_RADIUS - 1.0)) / cloudDepth;
}

float sunlitTopWeight(float height, float shadowHeight) {
  float direct = smoothstep(shadowHeight - 0.13, shadowHeight + 0.13, height);
  return direct * smoothstep(0.12, 0.78, height);
}

vec3 cloudSunset(float incidence, float sunlitTops) {
  float dusk = 1.0 - smoothstep(-0.025, 0.08, incidence);
  float warmth = smoothstep(-0.055, 0.035, incidence);
  vec3 sunset = mix(vec3(1.0, 0.32, 0.13), vec3(1.0, 0.68, 0.35), warmth);

  return sunset * dusk * sunlitTops;
}
