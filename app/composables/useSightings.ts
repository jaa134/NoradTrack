import { computed, watch, toRefs, ref, onMounted, onBeforeUnmount } from "vue";
import type { useTracker } from "../stores/tracker";
import { staleOrbit } from "../lib/catalogPolicy";
import { assess, nightWindow, type Sighting } from "../lib/planner";

const trainWindowMs = 30 * 60_000;

export function useSightings(s: ReturnType<typeof useTracker>) {
  const { tab, single, filter, day, active } = toRefs(s.planner);
  const site = ref<HTMLButtonElement>();
  let savedScroll = s.planner.scroll;

  function restorePosition() {
    const body = site.value?.closest(".drawer-body");
    if (!body || savedScroll <= 0) return;
    body.scrollTop = savedScroll;
    if (!s.calculating || body.scrollTop >= savedScroll - 1) savedScroll = 0;
  }

  onMounted(restorePosition);
  watch([() => s.passes, () => s.calculating], restorePosition, { flush: "post" });

  onBeforeUnmount(() => {
    const body = site.value?.closest(".drawer-body");
    if (body) s.planner.scroll = body.scrollTop;
  });

  watch(tab, (t) => {
    s.days = t === "7 days" ? 7 : 1;
    day.value = "";
    savedScroll = 0;
  });

  const localDay = (time: number) =>
    new Date(time).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  const dates = computed(() => [...new Set(s.passes.map((p) => localDay(p.start.time)))]);

  const old = (p: Sighting) => staleOrbit(s.byID.get(p.id)?.epoch ?? 0, s.now);
  const mag = (p: Sighting) => assess(p, s.place!).magnitude.toFixed(1);

  const minute = computed(() => Math.floor(s.now / 60000) * 60000);
  const sec = computed(() => Math.floor(s.now / 1000) * 1000);
  const night = computed(() => nightWindow(s.place!, minute.value));

  const upcoming = computed(() =>
    s.passes.filter(
      (p) =>
        p.end.time > sec.value &&
        (!filter.value || p.visible) &&
        (!single.value || p.id === s.selected) &&
        (!day.value || localDay(p.start.time) === day.value),
    ),
  );

  const ranked = computed(() => {
    const interval = night.value;
    if (!interval) return [];

    const grouped = (p: Sighting) =>
      s.clusters.some((c) => c.train?.includes(p.id) && Math.abs(c.peak.time - p.peak.time) < trainWindowMs);
    const pool: Sighting[] = [...s.passes.filter((p) => !grouped(p)), ...s.clusters];

    return pool
      .filter((p) => p.visible && p.end.time > Math.max(interval.start, sec.value) && p.start.time < interval.end)
      .map((p) => ({ p, ...assess(p, s.place!) }))
      .sort((a, b) => b.score - a.score);
  });

  const next = computed(() => ranked.value.map((a) => a.p).sort((a, b) => a.start.time - b.start.time)[0]);
  const pick = computed(
    () =>
      ranked.value.find((a) => a.p.id === active.value?.id && a.p.start.time === active.value.start.time) ??
      ranked.value[0],
  );

  watch(
    () => s.calculating,
    (pending) => {
      if (!pending && day.value && !dates.value.includes(day.value)) day.value = "";
    },
  );

  return {
    tab,
    single,
    filter,
    day,
    active,
    site,
    localDay,
    dates,
    old,
    mag,
    sec,
    night,
    upcoming,
    ranked,
    next,
    pick,
  };
}
