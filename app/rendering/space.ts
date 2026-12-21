import * as T from "three";
import { adaptExposure, ambientTarget, apparentSun } from "./atmosphere";
import { equatorial, moonAt, moonJ2000, skyRotation, stars } from "../lib/sky";
import { R } from "../lib/orbit";
import type { useTracker } from "../stores/tracker";

const axis = new T.Vector3(0, 1, 0);
const forward = new T.Vector3(0, 0, -1);

const moonRadius = 0.2727;
const solarRadius = 0.0046; // apparent radius in radians
const solarDistance = 840;
const haloRadii = 32;

// The depth buffer clips the disc itself. Fade the scattered light with the
// visible fraction of the disc, so it cannot peek around a foreground body.
export function sunVisibility(sun: T.Vector3, toBody: T.Vector3, radius: number) {
  const distance = toBody.length();
  if (distance <= radius) return 0;

  const separation = Math.acos(T.MathUtils.clamp(sun.dot(toBody) / distance, -1, 1));
  const angle = Math.asin(radius / distance);
  if (separation >= angle + solarRadius) return 1;
  if (separation <= angle - solarRadius) return 0;

  // Overlap of two apparent circles, measured in solar radii.
  const r = angle / solarRadius,
    d = separation / solarRadius;
  if (d <= 1 - r) return 1 - r * r;

  const x = T.MathUtils.clamp((d * d + 1 - r * r) / (2 * d), -1, 1);
  const y = Math.sqrt(1 - x * x);
  const overlap = Math.acos(x) + r * r * Math.atan2(y, d - x) - d * y;
  return T.MathUtils.clamp(1 - overlap / Math.PI, 0, 1);
}

export const heights = { Low: 550, GPS: 20200, Geostationary: 35786 };

export function horizonRadius(radius: number) {
  return Math.acos(Math.min(1, 1 / radius));
}

export function makeSpace(scene: T.Scene, texture: T.Texture, tracker: ReturnType<typeof useTracker>) {
  const heavens = new T.Group();
  const starlight = { value: 1 },
    view = new T.Vector3(),
    solarRay = new T.Vector3();
  let lastFrame = 0;
  const catalog = new T.BufferGeometry().setFromPoints(stars.map((s) => s.p.clone().multiplyScalar(950)));

  catalog.setAttribute(
    "mag",
    new T.Float32BufferAttribute(
      stars.map((s) => s.mag),
      1,
    ),
  );

  catalog.setAttribute(
    "color",
    new T.Float32BufferAttribute(
      stars.flatMap((s) => new T.Color(s.color).toArray()),
      3,
    ),
  );

  const dots = new T.Points(
    catalog,
    new T.ShaderMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { starlight, scale: { value: Math.min(2, devicePixelRatio) } },
      vertexShader: `attribute float mag; uniform float scale,starlight; varying vec4 tint;
   void main(){float b=clamp(1.-mag/7.,.15,1.3);
   tint=vec4(color,(.31+.66*b)*starlight); gl_PointSize=scale*(1.5+2.8*b*b);
   gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec4 tint;void main(){float d=length(gl_PointCoord-.5);gl_FragColor=tint*(1.-smoothstep(.02,.51,d));}`,
    }),
  );

  const band = new T.Mesh(
    new T.SphereGeometry(980, 64, 48),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      transparent: true,
      blending: T.AdditiveBlending,
      uniforms: {
        starlight,
        pole: { value: equatorial(192.85948, 27.12825) },
        core: { value: equatorial(266.405, -28.936) },
      },
      vertexShader: `varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 v;uniform vec3 pole,core;uniform float starlight;
   float hash(vec3 p){p=fract(p*vec3(.1031,.11369,.13787));p+=dot(p,p.yzx+19.19);return fract((p.x+p.y)*p.z);}

   float dust(vec3 x){vec3 p=floor(x),t=fract(x); t=t*t*(3.-2.*t);
    vec3 a=vec3(1,0,0),b=a.yxz,c=a.yzx;
    return mix(mix(mix(hash(p),hash(p+a),t.x),mix(hash(p+b),hash(p+a+b),t.x),t.y),
    mix(mix(hash(p+c),hash(p+a+c),t.x),mix(hash(p+b+c),hash(p+1.),t.x),t.y),t.z);}

   void main(){vec3 n=normalize(v);float g=dot(n,pole);
   float bulge=pow(max(dot(n,core),0.),8.);
   float mist=.52*dust(n*17.)+.29*dust(n*47.)+.14*dust(n*145.)+.05*dust(n*440.);
   float width=.13+.11*bulge;
   float density=exp(-g*g/(width*width))*max(.0,mist-.27);
   density*=.25+.75*smoothstep(.0,.05,abs(g+.045*(mist-.58)));
   gl_FragColor=vec4(mix(vec3(.24,.32,.49),vec3(.63,.47,.42),bulge),density*.82*starlight);}`,
    }),
  );

  heavens.add(dots, band);

  const moon = new T.Mesh(
    new T.SphereGeometry(moonRadius, 88, 64),
    new T.ShaderMaterial({
      uniforms: { albedo: { value: texture }, sun: { value: new T.Vector3() } },
      vertexShader: `varying vec2 st; varying vec3 n;void main(){st=uv;n=mat3(modelMatrix)*normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 st;varying vec3 n;uniform vec3 sun;uniform sampler2D albedo;
    void main(){float d=dot(normalize(n),sun);float light=smoothstep(-.025,.05,d)*(.65+.6*max(d,0.));
    vec3 base=texture2D(albedo,st).rgb;
    gl_FragColor=vec4(base*(vec3(.1,.14,.22)+light*.94),1.);}`,
    }),
  );

  const extent = solarDistance * Math.tan(solarRadius) * haloRadii;
  const visibility = { value: 1 };
  const solar = new T.Mesh(
    new T.PlaneGeometry(2 * extent, 2 * extent),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      // The canvas sits over a CSS sky. Reduce opacity with radiance so the
      // halo blends into both the Milky Way and the transparent background.
      blending: T.NormalBlending,
      uniforms: { visibility, haloRadii: { value: haloRadii } },

      vertexShader: `
        varying vec2 offset;
        uniform float haloRadii;

        void main() {
          offset = (uv * 2.0 - 1.0) * haloRadii;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,

      fragmentShader: `
        varying vec2 offset;
        uniform float visibility, haloRadii;

        void main() {
          float r = length(offset);
          float edge = max(0.5 * fwidth(r), 0.001);
          float disc = 1.0 - smoothstep(1.0 - edge, 1.0 + edge, r);

          float d = max(0.0, r - 1.0);
          float bloom = 0.56 * exp(-d * 0.92) + 0.23 * exp(-d * 0.25) + 0.075 * exp(-d * 0.095);
          bloom *= visibility * (1.0 - smoothstep(0.65, 1.0, r / haloRadii));
          vec3 warmth = mix(vec3(1.0, 0.91, 0.73), vec3(1.0, 0.69, 0.43), smoothstep(0.0, 6.0, d));
          vec3 light = mix(warmth, vec3(1.0, 0.995, 0.96), disc);
          gl_FragColor = vec4(light, mix(bloom, 1.0, disc));
        }`,
    }),
  );

  // Draw the deep sky first and leave Earth's atmospheric rim in front.
  heavens.renderOrder = -2;
  solar.renderOrder = -1;
  const toBody = new T.Vector3();

  const path = new T.Line(
    new T.BufferGeometry(),
    new T.LineBasicMaterial({ color: 0xffde9c, transparent: true, opacity: 0.65 }),
  );

  const ring = new T.LineLoop(
    new T.BufferGeometry(),
    new T.LineBasicMaterial({ color: 0x89fada, transparent: true, opacity: 0.94 }),
  );

  const cap = new T.Mesh(
    new T.SphereGeometry(1, 96, 48),
    new T.ShaderMaterial({
      depthWrite: false,
      transparent: true,
      uniforms: { axis: { value: new T.Vector3() }, bound: { value: 1 } },
      vertexShader: `varying vec3 n;void main(){n=normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position*1.002,1.);}`,
      fragmentShader: `varying vec3 n;uniform vec3 axis;uniform float bound;void main(){float d=dot(normalize(n),axis);if(d<bound)discard;gl_FragColor=vec4(.18,.98,.78,.2);}`,
    }),
  );

  const shell = new T.LineSegments(
    new T.WireframeGeometry(new T.SphereGeometry(1, 36, 18)),
    new T.LineBasicMaterial({ color: 0x6fbcff, opacity: 0.25, transparent: true, depthWrite: false }),
  );

  scene.add(heavens, moon, solar, path, ring, cap, shell);

  let day = -1,
    time = -1;
  const rotation = new T.Matrix4();
  let footprint = -1;

  function update(camera: T.PerspectiveCamera, sun: T.Vector3, now: number, reduced: boolean) {
    const t = tracker.time;

    if (time !== Math.floor(t / 1000)) {
      time = Math.floor(t / 1000);
      rotation.copy(skyRotation(t));
      heavens.quaternion.setFromRotationMatrix(rotation);
      moon.position.copy(moonAt(t).pos).applyMatrix4(rotation);
      // Keep the lunar near side facing Earth.
      const near = moon.position.clone().normalize().negate(),
        north = new T.Vector3(0, 0.9175, 0.3978).applyMatrix4(rotation);
      const west = near.clone().cross(north).normalize();
      moon.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(near, west.clone().cross(near), west));
      moon.material.uniforms.sun!.value.copy(sun);
    }

    heavens.visible = tracker.showStars;
    heavens.position.copy(camera.position);
    if (tracker.earthFX.atmosphere && tracker.style === "Earth") apparentSun(camera.position, sun, solarRay);
    else solarRay.copy(sun);
    solar.position.copy(camera.position).addScaledVector(solarRay, solarDistance);
    solar.quaternion.setFromUnitVectors(forward, solarRay);

    visibility.value =
      sunVisibility(solarRay, toBody.copy(camera.position).negate(), 1) *
      sunVisibility(solarRay, toBody.subVectors(moon.position, camera.position), moonRadius);

    solar.visible = tracker.showSun && visibility.value > 0;
    view.copy(forward).applyQuaternion(camera.quaternion);
    const distance = camera.position.length();

    const daylight = T.MathUtils.smoothstep(camera.position.dot(sun) / distance, -0.25, 0.7);
    const lookingDown = T.MathUtils.smoothstep(-view.dot(camera.position) / distance, 0.3, 1);
    const reflection = daylight * lookingDown * Math.min(1, 2.5 / distance);
    const alignment = view.dot(solarRay);
    const goal = ambientTarget(alignment, visibility.value, reflection, tracker.earthFX.exposure && tracker.showSun);

    const elapsed = (now - lastFrame) / 1000;
    const snap = reduced || !lastFrame || !tracker.earthFX.exposure || !heavens.visible;
    lastFrame = now;
    const next = snap ? goal : adaptExposure(starlight.value, goal, Math.min(0.1, elapsed));
    starlight.value = Math.abs(goal - next) < 0.002 ? goal : next;

    path.visible =
      tracker.showMoonOrbit &&
      tracker.mode === "Globe" &&
      !tracker.moonFocus &&
      !tracker.polarFocus &&
      !tracker.cinematic;

    if (path.visible) {
      if (day !== Math.floor(t / 86400000)) {
        day = Math.floor(t / 86400000);
        path.geometry.dispose();

        path.geometry = new T.BufferGeometry().setFromPoints(
          Array.from({ length: 161 }, (_, i) => moonJ2000((day + ((i - 80) * 27.322) / 160) * 86400000)),
        );
      }

      path.quaternion.copy(heavens.quaternion);
    }

    const globe = tracker.mode === "Globe" && !tracker.moonFocus && !tracker.polarFocus && !tracker.cinematic;
    shell.visible = globe && tracker.shells !== "Off";
    if (tracker.shells !== "Off") shell.scale.setScalar(1 + heights[tracker.shells] / R);
    const pt = tracker.detail;
    ring.visible = cap.visible = globe && tracker.footprint && !!pt;

    if (pt && ring.visible) {
      const normal = new T.Vector3(...pt.p);
      const theta = horizonRadius(normal.length());
      cap.material.uniforms.axis!.value.copy(normal.normalize());
      cap.material.uniforms.bound!.value = Math.cos(theta);
      ring.quaternion.setFromUnitVectors(axis, normal);

      if (Math.abs(footprint - theta) > 0.0001) {
        footprint = theta;
        ring.geometry.dispose();

        ring.geometry = new T.BufferGeometry().setFromPoints(
          Array.from({ length: 256 }, (_, i) =>
            new T.Vector3().setFromSphericalCoords(1.004, theta, (i * Math.PI) / 128),
          ),
        );
      }
    }

    return starlight.value !== goal;
  }

  return { update, moon };
}
