// Intersect the reflected view ray with the same unit Earth the camera orbits.
// Sample its existing global maps at a roughness-dependent level of detail.
uniform vec3 orbitalPosition;
uniform vec3 sunDirection;
uniform sampler2D day;
uniform sampler2D weather;
uniform float cloudAmount;
uniform float drift;
uniform float technical;

vec3 earthReflection(vec3 ray, float roughness) {
  float b = dot(ray, orbitalPosition);
  float discriminant = b * b - dot(orbitalPosition, orbitalPosition) + 1.0;
  if (b >= 0.0 || discriminant <= 0.0) return vec3(0.0);

  vec3 point = normalize(orbitalPosition - ray * (b + sqrt(discriminant)));
  float daylight = smoothstep(-0.18, 0.45, dot(point, sunDirection));
  vec3 color = vec3(0.16, 0.41, 0.76);

  if (technical < 0.5) {
    vec2 uv = vec2(atan(-point.z, point.x) / (2.0 * PI), asin(clamp(point.y, -1.0, 1.0)) / PI) + 0.5;
    float level = 1.0 + roughness * 6.0;
    color = textureLod(day, uv, level).rgb;
    float clouds = textureLod(weather, uv + vec2(drift, 0.0), level).r * cloudAmount;
    color = mix(color, vec3(0.84, 0.9, 1.0), clouds);
  }

  float rim = 1.0 - smoothstep(0.0, 0.12, discriminant);
  color = mix(color * color, vec3(0.1, 0.34, 0.86), rim);
  return color * daylight + vec3(0.008, 0.022, 0.048);
}

vec3 reflectedEarthLight(vec3 viewPosition, vec3 normal, vec3 specular, float roughness) {
  vec3 viewDir = normalize(viewPosition);
  vec3 ray = inverseTransformDirection(reflect(-viewDir, normal), viewMatrix);
  float fresnel = pow(1.0 - saturate(dot(normal, viewDir)), 5.0);
  vec3 reflectance = mix(specular, vec3(1.0), fresnel);
  return earthReflection(ray, roughness) * reflectance * (1.0 - roughness);
}

// Compress direct glints separately so sun-facing panels retain their grid.
vec3 spacecraftLight(vec3 diffuse, vec3 specular, vec3 reflection) {
  vec3 glint = specular / (1.0 + 2.4 * specular);
  vec3 light = diffuse + glint + reflection;
  vec3 highlights = max(light - 0.55, vec3(0.0));
  return min(light, vec3(0.55)) + 0.45 * (1.0 - exp(-highlights / 0.45));
}
