uniform float phase;

flat varying float secondary;
varying vec3 sight;
varying float height;
varying float surge;
varying float wave;
varying float pulse;
varying float thread;
varying float intensity;

// Suppress aliasing when one pixel covers several filaments.
float strand(float angle) {
  return sin(angle) * (1.0 - smoothstep(1.0, 3.14, fwidth(angle)));
}

vec3 emission(float rays) {
  float base = 0.105 + 0.019 * wave + 0.026 * secondary;
  float altitude = height - base;
  float lengthScale = 0.14 + 0.2 * pulse + 0.075 * surge;

  // Green fades quickly above the base. Red spreads into a wider upper band.
  float green = smoothstep(-0.073, 0.044, altitude) * exp(-max(0.0, altitude) / lengthScale);
  float red = smoothstep(0.13, 0.56, height) * (1.0 - smoothstep(0.45, 0.99, height));

  vec3 color = vec3(0.14, 1.0, 0.55) * green * rays;
  color += vec3(0.65, 0.11, 0.31) * red * (0.22 + 0.41 * surge) * mix(1.0, rays, 0.34);
  color += vec3(0.22, 0.08, 0.16) * exp(-abs(altitude) * 46.0) * pulse;
  return color;
}

void main() {
  float rays = 1.0
    + 0.22 * strand(187.0 * thread - 23.0 * phase)
    + 0.14 * strand(413.0 * thread + 37.0 * phase)
    + 0.10 * strand(823.0 * thread - 67.0 * phase);

  // Attenuate overlapping folds when the camera looks along a curtain.
  vec3 normal = normalize(cross(dFdx(sight), dFdy(sight)));
  float facing = smoothstep(0.09, 0.62, abs(dot(normal, normalize(sight))));
  float taper = 1.0 - smoothstep(0.58 + 0.13 * wave, 1.0, height);
  vec3 glow = emission(rays) * intensity * facing * taper;

  // Match opacity to radiance so the CSS sky shows through the dark gaps.
  float alpha = clamp(max(glow.r, max(glow.g, glow.b)), 0.00001, 1.0);
  gl_FragColor = vec4(glow / alpha, alpha);
}
