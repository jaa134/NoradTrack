// Inputs shared by the surface and the volumetric cloud shell.
varying vec3 world;

uniform vec3 sunDirection;
uniform float lighting;
uniform float atmosphere;
uniform float cloudAmount;

uniform sampler2D night;
uniform highp sampler3D noiseField;
