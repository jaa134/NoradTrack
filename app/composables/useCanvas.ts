import { onBeforeUnmount, onMounted, watch, type Ref } from "vue";
import { frameScheduler } from "../rendering/frameScheduler";

type Surface = { ctx: CanvasRenderingContext2D; w: number; h: number };
export function useCanvas(
  surface: Ref<HTMLCanvasElement | undefined>,
  paint: (frame: Surface) => void,
  extra: () => Array<Element | null | undefined> = () => [],
  maxScale: () => number = () => 2,
) {
  const { request, dispose } = frameScheduler(() => {
    const canvas = surface.value;
    if (!canvas) return;
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    const scale = Math.min(devicePixelRatio, maxScale());
    const width = Math.round(w * scale),
      height = Math.round(h * scale);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, w, h);
    paint({ ctx, w, h });
  });
  let observer: ResizeObserver | undefined;
  function observe() {
    observer?.disconnect();
    observer = new ResizeObserver(request);
    for (const el of [surface.value, ...extra()]) if (el) observer.observe(el);
    request();
  }
  onMounted(observe);
  watch(surface, observe, { flush: "post" });
  onBeforeUnmount(() => {
    observer?.disconnect();
    dispose();
  });
  return request;
}
export type { Surface };
