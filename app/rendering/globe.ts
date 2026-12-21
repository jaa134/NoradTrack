import * as T from "three";
import { atmosphereFragment, makeAurora } from "./atmosphere";
import { cloudFunctions, cloudNoise, volumeFragment } from "./clouds";
import type { terrainCache } from "./terrain";

const shellVertex = `
varying vec3 world;
void main(){
  world=(modelMatrix*vec4(position,1.)).xyz;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;

export function makeGlobe(
  textures: Record<"earth" | "night" | "atlas" | "clouds" | "height", T.Texture>,
  terrain: ReturnType<typeof terrainCache>,
) {
  const noise = cloudNoise();
  const uniforms = {
    ...terrain.uniforms,
    weather: { value: textures.clouds },
    observations: { value: textures.clouds },
    observed: { value: 0 },
    atmosphere: { value: 1 },

    noiseField: { value: noise },
    steps: { value: 6 },
    cloudAmount: { value: 1 },
    drift: { value: 0 },
    stormTime: { value: 0 },
    storms: { value: 0 },
    volume: { value: 1 },

    day: { value: textures.earth },
    night: { value: textures.night },
    atlas: { value: textures.atlas },
    heightMap: { value: textures.height },
    relief: { value: 1 },
    lighting: { value: 1 },
    technical: { value: 0 },
    sunDirection: { value: new T.Vector3(0, 0, 1) },
  };

  const material = new T.ShaderMaterial({
    uniforms,
    vertexShader: `
      uniform sampler2D heightMap;
      uniform float relief,technical;
      varying vec2 st;
      varying vec3 world;

      void main(){
        st=uv;
        float height=texture2D(heightMap,uv).r*.00139*relief*(1.-technical);
        vec3 p=position*(1.+height);
        world=(modelMatrix*vec4(p,1.)).xyz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,

    fragmentShader: `
      varying vec2 st;
      varying vec3 world;
      uniform sampler2D day,night,atlas,heightMap;
      uniform highp sampler2DArray tiles;
      uniform vec2 tileIndex[9];
      uniform float detailMix,relief,cloudAmount,volume,technical,lighting,atmosphere;
      uniform vec3 sunDirection;
      ${cloudFunctions}

      // Only feather an edge while its neighbor is missing or loading.
      float neighbor(vec2 tile){
        float id=tile.y*24.+mod(tile.x,24.);
        for(int i=0;i<9;i++){
          if(tileIndex[i].x==id)return tileIndex[i].y;
        }
        return 0.;
      }

      vec3 ground(vec2 uv){
        vec3 base=texture2D(day,uv).rgb;
        if(detailMix<=0.)return base;

        vec2 pos=vec2(uv.x,1.-uv.y)*vec2(24.,12.);
        vec2 tile=min(floor(pos),vec2(23.,11.));
        float id=tile.y*24.+tile.x;
        vec2 within=pos-tile;
        vec2 edge=min(within,1.-within);

        vec2 fade=smoothstep(vec2(0.),vec2(.018),edge);
        if(fade.x<1.)fade.x=mix(fade.x,1.,neighbor(tile+vec2(sign(within.x-.5),0.)));
        if(fade.y<1.)fade.y=mix(fade.y,1.,neighbor(tile+vec2(0.,sign(within.y-.5))));
        float blend=min(fade.x,fade.y)*detailMix;
        float pixels=max(length(dFdx(pos)),length(dFdy(pos)))*900.;
        blend*=1.-smoothstep(1.1,5.,pixels);

        for(int i=0;i<9;i++){
          if(tileIndex[i].x==id){
            vec3 fine=texture(tiles,vec3(within,float(i))).rgb;
            return mix(base,fine,tileIndex[i].y*blend);
          }
        }

        return base;
      }

      vec3 slope(vec3 n){
        if(relief==0.)return n;

        vec2 dx=vec2(1./float(textureSize(heightMap,0).x),0.);
        vec2 dy=vec2(0.,dx.x*2.);
        float h=texture2D(heightMap,st).r;
        vec2 slope=vec2(texture2D(heightMap,st+dx).r-h,texture2D(heightMap,st+dy).r-h);
        vec3 east=normalize(vec3(n.z,0.,-n.x));
        vec3 north=cross(n,east);
        return normalize(n-(east*slope.x+north*slope.y)*.00037/dx.x);
      }

      void main(){
        vec3 n=normalize(world);
        vec3 eye=normalize(cameraPosition-world);
        float rim=1.-clamp(dot(n,eye),0.,1.);
        float sun=mix(.7,dot(sunDirection,n),lighting);
        float dayAmount=smoothstep(-.13,.105,sun);

        if(technical>.5){
          gl_FragColor=vec4(texture2D(atlas,st).rgb*(.62+.42*dayAmount)+vec3(.08,.37,.44)*pow(rim,3.),1.);
          return;
        }

        vec3 land=ground(st);
        float incidence=mix(.7,dot(sunDirection,slope(n)),lighting);
        float water=smoothstep(.02,.23,land.b-land.r);
        float glint=pow(max(0.,dot(reflect(-sunDirection,n),eye)),60.)*lighting*water;
        vec3 lit=land*(.52+.63*max(0.,incidence))+vec3(.008,.025,.044);
        lit+=glint*vec3(.4,.36,.27);

        vec3 lights=texture2D(night,st).rgb;
        vec3 dark=vec3(.004,.016,.038)+land*vec3(.047,.075,.125);
        dark+=lights*vec3(.74,.55,.31)+max(0.,lights.r-.095)*vec3(1.12,.7,.4);

        if(cloudAmount>.0){
          vec3 shadowPos=normalize(n+sunDirection*(.00149/max(.105,sun)));
          float shade=coverage(cloudCoords(shadowPos));
          lit*=1.-.48*shade*cloudAmount*lighting;

          if(volume<.5){
            float amount=coverage(st);
            vec3 vapour=vec3(.9,.94,1.)*(.51+.63*max(0.,sun));
            lit=mix(lit,vapour,amount*cloudAmount);
            dark=mix(dark,vec3(.07,.11,.18),amount*cloudAmount*.74);
            dark+=vec3(.82,.84,1.)*lightning(st,amount,dayAmount);
          }
        }

        vec3 col=mix(dark,lit,dayAmount);

        if(atmosphere>.5){
          float thickness=pow(rim,2.85);
          float facing=pow(max(0.,dot(-eye,sunDirection)),32.)*lighting;
          float dusk=exp(-abs(sun+.015)*11.)*lighting;
          float air=1.-exp(-2.6*max(0.,length(cameraPosition-world)));
          float blue=(.1+.9*dayAmount)*(1.-.83*dusk);
          vec3 haze=vec3(.105,.375,.77)*blue+vec3(.032,.055,.14)*dusk;
          vec3 amber=mix(vec3(.82,.22,.045),vec3(1.,.64,.20),facing);
          col*=1.-thickness*air*.43;
          col+=haze*thickness*air;
          col+=amber*dusk*(.106+thickness*(.36+.68*facing))*air;
          col+=vec3(.48,.62,.68)*pow(rim,10.)*blue*air;
        }

        gl_FragColor=vec4(col,1.);
      }`,
  });

  const globe = new T.Mesh(new T.SphereGeometry(1, 320, 192), material);

  const haze = new T.Mesh(
    new T.SphereGeometry(1.024, 192, 120),
    new T.ShaderMaterial({
      uniforms,
      transparent: true,
      side: T.BackSide,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: shellVertex,
      fragmentShader: atmosphereFragment,
    }),
  );

  const clouds = new T.Mesh(
    new T.SphereGeometry(1.00235, 320, 192),
    new T.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: shellVertex,
      fragmentShader: volumeFragment,
    }),
  );

  const aurora = makeAurora(uniforms.sunDirection, uniforms.stormTime);
  haze.renderOrder = -0.9;
  clouds.renderOrder = -0.8;
  globe.add(haze, clouds, aurora);

  return { globe, uniforms, haze, clouds, aurora, noise };
}
