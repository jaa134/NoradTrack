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

// Look nearly tangent to Earth from the midnight side of the magnetic oval.
export function polarPose(sun: T.Vector3) {
  const pole = new T.Vector3(0.058, 0.985, 0.16).normalize();
  if (pole.dot(sun) > 0) pole.negate();
  const night = sun.clone().addScaledVector(pole, -sun.dot(pole)).normalize().negate();
  const direction = (angle: number) =>
    pole.clone().multiplyScalar(Math.cos(angle)).addScaledVector(night, Math.sin(angle));

  const up = direction(0.89);
  const eye = up.clone().multiplyScalar(1.165);
  const aim = direction(0.346).multiplyScalar(1.013);
  const rotation = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(eye, aim, up));
  return { eye, rotation, fov: 32 };
}

// Rippling magnetic ovals, with a green lower curtain and diffuse red tops.
export function makeAurora(sun: { value: T.Vector3 }, clock: { value: number }) {
  const group = new T.Group();

  for (const side of [-1, 1]) {
    const geometry = new T.PlaneGeometry(1, 1, 480, 10);
    const material = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      blending: T.AdditiveBlending,
      forceSinglePass: true,
      uniforms: { sunDirection: sun, clock, hemisphere: { value: side } },

      vertexShader: `
      uniform float clock,hemisphere;
      uniform vec3 sunDirection;
      varying vec3 v;

      void main(){
        float x=uv.x*6.2831853;
        float h=uv.y;
        float time=clock*.12*hemisphere;
        float wave=.026*sin(4.*x+time)+.015*sin(11.*x-2.*time)+.006*sin(28.*x+time);
        float r=.346+wave+.012*h;

        vec3 pole=normalize(vec3(.058,.985,.16))*hemisphere;
        vec3 east=normalize(cross(vec3(0.,0.,1.),pole));
        vec3 n=pole*cos(r)+(east*cos(x)+cross(pole,east)*sin(x))*sin(r);
        float height=.012+h*(.035+.009*sin(7.*x+time)+.01*sin(16.*x-time));
        float darkness=1.-smoothstep(-.38,.015,dot(n,sunDirection));

        vec3 direction=normalize(cameraPosition-n*(1.+height));
        vec3 inward=normalize(pole-n*dot(n,pole));
        float face=smoothstep(.04,.55,abs(dot(inward,direction)));
        v=vec3(x,h,darkness*(.18+.82*face));
        gl_Position=projectionMatrix*viewMatrix*vec4(n*(1.+height),1.);
      }`,

      fragmentShader: `
      uniform float clock;
      varying vec3 v;

      void main(){
        float a=v.x,h=v.y;
        float energy=.5+.26*sin(a*5.+clock*.23)+.17*sin(a*13.-clock*.4)+.10*sin(a*37.+clock*.44);
        float rays=.82+.12*sin(217.*a+4.*sin(47.*a+clock*.46))+.06*sin(679.*a);

        // Fade folds when seen edge-on to soften overlapping sheets.
        float fold=1.-.68*smoothstep(.013,.065,fwidth(a));
        float alpha=fold*v.z*rays*smoothstep(.0,.19,h)*pow(max(0.,1.-h),1.4)*(.19+energy);
        vec3 color=mix(vec3(.11,1.,.53),vec3(.83,.2,.68),smoothstep(.32,.94,h));
        gl_FragColor=vec4(color,alpha*.94);
      }`,
    });

    const curtain = new T.Mesh(geometry, material);
    curtain.frustumCulled = false;
    curtain.renderOrder = 3;
    group.add(curtain);
  }

  return group;
}
