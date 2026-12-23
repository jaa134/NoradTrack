// Applied in display color so the basic model keeps its existing light and
// shadow detail while the orange panels take on a cooler, quieter tint.
uniform vec2 preview;

vec3 loadingColor(vec3 color, vec2 position) {
  float luminance = dot(color, vec3(0.25, 0.62, 0.13));
  vec3 cool = vec3(0.67, 0.80, 0.89) * luminance + 0.12 * color + vec3(0.0, 0.07, 0.11);

  // The band travels across the model in camera space, independent of zoom.
  if (preview.y > 0.0) {
    float center = (fract(preview.y / 1.85) - 0.5) * 18.0;
    float bend = sin(position.x * 0.5 + preview.y * 2.7) * 0.42;
    float distance = abs(position.y - center - bend - 0.14 * position.x);
    float wave = 1.0 - smoothstep(0.0, 1.8, distance);
    cool = mix(cool, vec3(0.72, 0.95, 1.0), 0.4 * wave);
  }

  return mix(color, cool, preview.x);
}
