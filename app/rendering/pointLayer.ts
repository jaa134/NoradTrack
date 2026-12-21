import * as T from "three";
import type { useTracker } from "../stores/tracker";
import { drift } from "./orbitLayers";

export function pointLayer(scene: T.Scene, s: ReturnType<typeof useTracker>) {
  const dots = new T.Points(
    new T.BufferGeometry(),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { elapsed: { value: 0 }, size: { value: 2 }, opacity: { value: 0.55 } },
      vertexShader:
        "attribute vec3 velocity; uniform float elapsed,size;void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position+velocity*elapsed,1.);gl_PointSize=size;}",
      fragmentShader:
        "uniform float opacity;void main(){float a=1.-smoothstep(.21,.5,distance(gl_PointCoord,vec2(.5)));gl_FragColor=vec4(.44,.88,1.,opacity*a);}",
    }),
  );
  dots.frustumCulled = false;
  scene.add(dots);

  function positions() {
    if (!s.data || s.data.slots) return;
    const p = s.data.points;
    const buffer = dots.geometry.getAttribute("position") as T.BufferAttribute | undefined;

    if (!buffer || buffer.array.length !== p.length) {
      dots.geometry.dispose();
      dots.geometry = new T.BufferGeometry();
      dots.geometry.setAttribute("position", new T.BufferAttribute(p, 3).setUsage(T.DynamicDrawUsage));
      dots.geometry.setIndex(s.mask);
    } else {
      buffer.array = p;
      buffer.needsUpdate = true;
    }

    const velocity = dots.geometry.getAttribute("velocity") as T.BufferAttribute | undefined;

    if (!velocity || velocity.array.length !== p.length)
      dots.geometry.setAttribute("velocity", new T.BufferAttribute(s.data.velocity ?? new Float32Array(p.length), 3));
    else {
      if (s.data.velocity) velocity.array = s.data.velocity;
      else velocity.array.fill(0);
      velocity.needsUpdate = true;
    }
  }

  function render(width: number, ratio: number, visible: boolean) {
    dots.material.uniforms.elapsed!.value = drift(s);

    dots.visible =
      visible && s.mask.length > 0 && !!s.data && !s.data.slots && !!dots.geometry.getAttribute("position");

    const sparse = s.mask.length < 500;
    dots.material.uniforms.size!.value = ratio * (sparse ? 5 : width < 560 ? 1.8 : 2.15);

    dots.material.uniforms.opacity!.value =
      (sparse ? 0.95 : width < 560 ? 0.52 : 0.64) * (s.detail && !s.focusHint ? (sparse ? 0.74 : 0.48) : 1);
  }

  return { positions, render, filter: (indices: number[]) => dots.geometry.setIndex(indices) };
}
