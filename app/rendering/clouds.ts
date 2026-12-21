import * as T from "three";

// Repeating, trilinearly filtered value noise carves three-dimensional detail
// into the large-scale map without requiring a network volume texture.
export function cloudNoise() {
  const n = 48,
    bytes = new Uint8Array(n * n * n);
  let seed = 23213;

  for (let i = 0; i < bytes.length; i++) {
    seed = (seed * 16807) % 2147483647;
    bytes[i] = Math.floor((256 * seed) / 2147483647);
  }

  const volume = new T.Data3DTexture(bytes, n, n, n);
  volume.format = T.RedFormat;
  volume.wrapS = volume.wrapT = volume.wrapR = T.RepeatWrapping;
  volume.minFilter = volume.magFilter = T.LinearFilter;
  volume.needsUpdate = true;
  return volume;
}

export const cloudFunctions = `
uniform sampler2D weather, observations;
uniform float observed,drift,stormTime,storms;

vec2 cloudCoords(vec3 n){
 return vec2(.5+atan(-n.z,n.x)*.159154943,.5+asin(clamp(n.y,-1.,1.))*.318309886);
}

float coverage(vec2 uv){
 vec2 wind=vec2(drift,0.);
 vec2 sampleUV=uv+wind;
 float macro=texture2D(weather,sampleUV).r;
 float detail=texture2D(weather,vec2(uv.x*4.+.32,fract(uv.y*5.+.126))+wind*5.).r;
 float amount=clamp(macro*(.95+.66*detail)+.1*detail,0.,1.);

 if(observed>.5){
   vec2 data=texture2D(observations,uv).rg;
   // The green mask is filtered alongside coverage. Normalize by valid
   // samples and use the broader neighborhood to model gaps between swaths.
   vec2 region=textureLod(observations,uv,5.2).rg;
   float nearby=clamp(region.r/max(.04,region.g),0.,1.);
   float fraction=clamp(data.r/max(.04,data.g),0.,1.);
   float model=mix(amount,nearby*(.67+.53*detail),smoothstep(.04,.66,region.g));
   amount=mix(model,fraction*(.72+.31*detail),smoothstep(.25,.95,data.g));
 }

 return amount;
}

float lightning(vec2 uv,float amount,float day){
 if(storms<.5||day>.6||amount<.27)return 0.;

 vec2 cell=uv*vec2(76.,38.);
 vec2 id=floor(cell);
 float rand=fract(sin(dot(id,vec2(13.57,42.76)))*4178.23);
 float t=fract(stormTime/14.+rand)*14.;
 vec2 delta=fract(cell)-.5;
 float burst=exp(-15.*t*t)+.47*exp(-65.*(t-.38)*(t-.38));
 return burst*smoothstep(.27,.57,amount)*(1.-day)*exp(-dot(delta,delta)*38.);
}
`;

export const volumeFragment = `
varying vec3 world;
uniform highp sampler3D noiseField;
uniform vec3 sunDirection;
uniform float lighting,cloudAmount,atmosphere;
uniform int steps;
${cloudFunctions}

void main(){
  vec3 ray=normalize(world-cameraPosition);

  // Distances in Earth radii. Intersect the outer and inner shell before
  // integrating optical depth along the actual view ray, including the limb.
  float origin=dot(cameraPosition,ray);
  float nearRadius=1.00032,farRadius=1.00235;
  float d2=dot(cross(cameraPosition,ray),cross(cameraPosition,ray));
  float outer=sqrt(max(0.,farRadius*farRadius-d2));
  float inner=sqrt(max(0.,nearRadius*nearRadius-d2));
  vec3 tangent=cameraPosition-origin*ray;
  float thickness=outer-inner;

  vec3 entry=tangent-outer*ray;
  vec3 mid=entry+ray*thickness*.5;
  vec3 n=normalize(mid);
  vec2 uv=cloudCoords(n);
  float map=coverage(uv);
  if(map<.035)discard;

  float incidence=mix(.75,dot(n,sunDirection),lighting);
  float day=smoothstep(-.12,.14,incidence);
  float warm=exp(-abs(incidence+.018)*10.)*lighting;
  float scatter=pow(max(0.,dot(sunDirection,ray)),16.);
  float stepSize=thickness/float(steps);
  float alpha=0.,lit=0.;
  vec3 wind=vec3(drift*2.,0.,drift);

  for(int i=0;i<10;i++){
    if(i>=steps||alpha>.99)break;
    vec3 p=entry+ray*((float(i)+.5)*stepSize);
    float h=clamp((length(p)-nearRadius)/(farRadius-nearRadius),0.,1.);
    float vertical=smoothstep(.0,.18,h)*(1.-smoothstep(.35+.36*map,1.,h));
    vec3 q=p*5.+wind;
    float billow=texture(noiseField,q).r*.58+texture(noiseField,q*4.1).r*.29+texture(noiseField,q*13.).r*.13;
    float density=vertical*max(0.,map+(billow-.54)*.75-.074);
    float extinction=1.-exp(-density*min(stepSize*1460.,10./float(steps)));
    float shade=texture(noiseField,q+sunDirection*.009).r;
    float weight=(1.-alpha)*extinction;
    lit+=weight*(.59+.48*h+.35*(billow-shade));
    alpha+=weight;
  }

  vec3 high=vec3(.9,.95,1.)*(.52+.65*max(0.,incidence)+.25*scatter);
  vec3 col=mix(vec3(.058,.092,.16),high,day)*lit/max(.0001,alpha);
  col+=vec3(.77,.33,.085)*warm*(.43+.57*scatter)*atmosphere;
  float rim=pow(1.-abs(dot(n,ray)),4.)*atmosphere;
  col=mix(col,vec3(.31,.59,.95)*(.22+.78*day),rim*.83);
  col+=vec3(.85,.84,1.)*lightning(uv,map,day);
  gl_FragColor=vec4(col,alpha*cloudAmount*(.62+.38*day));
}`;
