varying vec3 world;

uniform vec3 sunDirection;
uniform float lighting;
uniform float cloudAmount;
uniform float atmosphere;
uniform int steps;

// Inner and outer radii of the cloud layer, in Earth units.
const float innerRadius = 1.00032;
const float outerRadius = 1.00235;

float cloudNoise(vec3 point) {
  return texture(noiseField, point).r * 0.58
    + texture(noiseField, point * 4.1).r * 0.29
    + texture(noiseField, point * 13.0).r * 0.13;
}

void main() {
  // Intersect both shells to find the distance traveled through the clouds.
  vec3 ray = normalize(world - cameraPosition);
  vec3 perpendicular = cross(cameraPosition, ray);
  float distanceSquared = dot(perpendicular, perpendicular);
  float outer = sqrt(max(0.0, outerRadius * outerRadius - distanceSquared));
  float inner = sqrt(max(0.0, innerRadius * innerRadius - distanceSquared));
  float thickness = outer - inner;

  vec3 tangent = cameraPosition - dot(cameraPosition, ray) * ray;
  vec3 entry = tangent - outer * ray;
  vec3 normal = normalize(entry + ray * thickness * 0.5);
  vec2 uv = cloudUV(normal);
  float cover = sampleCloudCoverage(uv);
  if (cover < 0.035) discard;

  float incidence = mix(0.75, dot(normal, sunDirection), lighting);
  float daylight = smoothstep(-0.12, 0.14, incidence);
  float warm = exp(-abs(incidence + 0.018) * 10.0) * lighting;
  float scatter = pow(max(0.0, dot(sunDirection, ray)), 16.0);

  // Accumulate light from front to back until the cloud becomes opaque.
  vec3 wind = vec3(drift * 2.0, 0.0, drift);
  float stepSize = thickness / float(steps);
  float alpha = 0.0;
  float lit = 0.0;

  for (int i = 0; i < 10; i++) {
    if (i >= steps || alpha > 0.99) break;

    vec3 point = entry + ray * ((float(i) + 0.5) * stepSize);
    float height = clamp((length(point) - innerRadius) / (outerRadius - innerRadius), 0.0, 1.0);
    float vertical = smoothstep(0.0, 0.18, height) * (1.0 - smoothstep(0.35 + 0.36 * cover, 1.0, height));

    vec3 samplePoint = point * 5.0 + wind;
    float billow = cloudNoise(samplePoint);
    float density = vertical * max(0.0, cover + (billow - 0.54) * 0.75 - 0.074);
    float extinction = 1.0 - exp(-density * min(stepSize * 1460.0, 10.0 / float(steps)));

    float shade = texture(noiseField, samplePoint + sunDirection * 0.009).r;
    float weight = (1.0 - alpha) * extinction;
    lit += weight * (0.59 + 0.48 * height + 0.35 * (billow - shade));
    alpha += weight;
  }

  vec3 sunlit = vec3(0.9, 0.95, 1.0) * (0.52 + 0.65 * max(0.0, incidence) + 0.25 * scatter);
  vec3 color = mix(vec3(0.058, 0.092, 0.16), sunlit, daylight) * lit / max(0.0001, alpha);
  color += vec3(0.77, 0.33, 0.085) * warm * (0.43 + 0.57 * scatter) * atmosphere;

  float rim = pow(1.0 - abs(dot(normal, ray)), 4.0) * atmosphere;
  color = mix(color, vec3(0.31, 0.59, 0.95) * (0.22 + 0.78 * daylight), rim * 0.83);

  vec3 flash = lightning(uv, cover, daylight);
  color = mix(color, vec3(1.0), flash);
  float opacity = alpha * cloudAmount * (0.62 + 0.38 * max(daylight, flash.b));
  gl_FragColor = vec4(color, opacity);
}
