import { computed, ref, type Ref } from "vue";
import type { Pass } from "../lib/orbit";
export function playback(
  passWindow: Ref<Pass | null>,
  post: () => void,
  lastSent: () => number,
  cadence: () => number,
) {
  let lastTick = 0,
    stopAt = 0;
  function dayLapse() {
    passWindow.value = null;
    jump(time.value, 1440);
    stopAt = time.value + 86400000;
  }

  const rate = ref(1),
    live = ref(true),
    time = ref(Date.now()),
    now = ref(time.value);
  const clockText = computed(() =>
    new Date(time.value).toLocaleTimeString(undefined, {
      hourCycle: "h23",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }),
  );
  function jump(t: number, speed = 0) {
    stopAt = 0;
    const active = passWindow.value;
    if (active && (t < active.start.time || t > active.end.time)) passWindow.value = null;
    live.value = false;
    rate.value = speed;
    time.value = t;
    lastTick = Date.now();
    post();
  }
  function playPass() {
    const p = passWindow.value;
    if (p) jump(p.start.time, Math.min(300, Math.max(1, Math.round((p.end.time - p.start.time) / 15000))));
  }
  function realtime() {
    passWindow.value = null;
    stopAt = 0;
    live.value = true;
    rate.value = 1;
    time.value = Date.now();
    lastTick = time.value;
    post();
  }
  function run() {
    const t = Date.now();
    now.value = t;
    if (!document.hidden) {
      if (live.value) time.value = t;
      else if (rate.value) {
        time.value += (t - lastTick) * rate.value;
        if (stopAt && time.value >= stopAt) jump(stopAt);
        const p = passWindow.value;
        if (p && ((rate.value > 0 && time.value >= p.end.time) || (rate.value < 0 && time.value <= p.start.time))) {
          jump(rate.value > 0 ? p.end.time : p.start.time);
        }
      }
      if (Math.abs(time.value - lastSent()) >= cadence()) post();
    }
    lastTick = t;
  }

  return { dayLapse, rate, live, time, now, clockText, jump, playPass, realtime, run };
}
