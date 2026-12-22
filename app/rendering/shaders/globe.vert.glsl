uniform sampler2D heightMap;
uniform float relief;
uniform float technical;

varying vec2 st;
varying vec3 world;

void main() {
  st = uv;
  float height = texture2D(heightMap, uv).r * 0.00139 * relief * (1.0 - technical);
  vec3 point = position * (1.0 + height);

  world = (modelMatrix * vec4(point, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(point, 1.0);
}
