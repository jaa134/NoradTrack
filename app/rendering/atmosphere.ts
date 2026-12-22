import * as T from "three";

// Approximate deflection of rays that graze the atmosphere. This affects
// the solar disc in space only. All observer calculations use geometric angles.
export function apparentSun(observer: T.Vector3, sun: T.Vector3, result: T.Vector3) {
  result.copy(sun);
  const d = observer.length();
  if (d <= 1.001) return result;
  const towards = -observer.dot(sun) / d;
  const gap = Math.acos(T.MathUtils.clamp(towards, -1, 1)) - Math.asin(1 / d);
  if (Math.abs(gap) > 0.027) return result;
  const angle = 0.0036 * Math.exp(-Math.abs(gap) * 190) * (1 - T.MathUtils.smoothstep(Math.abs(gap), 0.019, 0.027));
  const tangent = angle / Math.sqrt(Math.max(1e-7, 1 - towards * towards));
  return result
    .multiplyScalar(1 + towards * tangent)
    .addScaledVector(observer, tangent / d)
    .normalize();
}

export function ambientTarget(facing: number, visible: number, daylight: number, sunEnabled: boolean) {
  if (!sunEnabled) return 1;
  const glare = T.MathUtils.smoothstep(facing, 0.6, 0.996) * visible;
  return (1 - 0.46 * T.MathUtils.clamp(daylight, 0, 1)) * (1 - 0.985 * glare);
}

export function adaptExposure(current: number, target: number, seconds: number) {
  const tau = current > target ? 0.24 : 1.15;
  return T.MathUtils.lerp(current, target, 1 - Math.exp(-seconds / tau));
}

export const atmosphereFragment = `
varying vec3 world;
uniform float lighting;
uniform vec3 sunDirection;

void main(){
  vec3 ray=normalize(world-cameraPosition);
  vec3 tangent=cross(ray,cross(cameraPosition,ray));
  float altitude=max(0.,length(tangent)-1.);
  vec3 n=normalize(tangent);
  float mu=dot(ray,sunDirection);
  float elevation=mix(.6,dot(n,sunDirection),lighting);
  float daylight=smoothstep(-.21,.19,elevation);
  float forward=pow(max(0.,mu),48.)*lighting;

  // A grazing ray has a longer path through the exponential air column.
  float column=exp(-altitude*330.)*(1.-smoothstep(.012,.024,altitude));
  float aerosol=exp(-altitude*1000.);
  vec3 rayleigh=vec3(.11,.42,1.)*(.74+.26*mu*mu);
  vec3 scatter=rayleigh*(1.-exp(-column*2.8))*(.14+.86*daylight);

  float twilight=exp(-pow(abs(elevation+.025)*9.,2.))*lighting;
  float amber=twilight*(.27+.73*forward);
  vec3 sunset=mix(vec3(1.,.26,.045),vec3(1.,.76,.32),aerosol);
  scatter+=sunset*amber*(1.-exp(-4.5*column));
  scatter+=vec3(.68,.86,1.)*(.35+1.1*forward)*aerosol*(.1+.9*daylight);
  scatter+=vec3(.08,.20,.62)*twilight*column*(1.-aerosol);

  float alpha=clamp(max(scatter.r,max(scatter.g,scatter.b)),.00001,1.);
  gl_FragColor=vec4(scatter/alpha,alpha);
}`;
