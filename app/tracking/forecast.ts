import type { PredictionWorker } from "../types/workers";
import { computed, ref, shallowRef, watch, type Ref } from "vue";
import { featured, type Pass, type RecordEntry, type Place } from "../lib/orbit";
import { viewingTarget, type Sighting } from "../lib/planner";
import type { Mode, Panel } from "../stores/tracker";

export type TargetProvider = (ids: number[], trains: boolean, ready: (rows: RecordEntry[]) => void) => void;

export function forecasts(deps: {
  panel: Ref<Panel>;
  mode: Ref<Mode>;
  finder: Ref<boolean>;
  selected: Ref<number>;
  saved: Ref<number[]>;
  place: Ref<Place | null>;
  now: Ref<number>;
}) {
  const { panel, mode, finder, selected, saved, place, now } = deps;

  const days = ref(1),
    minimum = ref(10),
    checking = ref(false);

  const passes = shallowRef<Pass[]>([]),
    clusters = shallowRef<Sighting[]>([]),
    chosen = shallowRef<Pass | null>(null);

  const calculating = ref(false),
    predictionError = ref(false);

  let worker: PredictionWorker | undefined,
    supply: TargetProvider | undefined,
    request = 0;

  const target = computed(() =>
    viewingTarget(passes.value, finder.value ? chosen.value : null, selected.value, now.value),
  );

  const purpose = computed(() => {
    if (finder.value) return "guide";
    if (panel.value === "Passes") return "plan";
    if (mode.value === "Radar") return "radar";
    if (mode.value === "Sky" && selected.value) return "sky";
    return "";
  });

  function clear() {
    calculating.value = checking.value = predictionError.value = false;
    passes.value = [];
    clusters.value = [];
  }

  let known = new Set<number>(),
    trainsReady = false,
    restarts = 0;

  function predict() {
    const token = ++request;

    if (!supply || !place.value || !purpose.value) {
      worker?.postMessage({ request: token, type: "cancel", forget: !place.value });
      clear();
      return;
    }

    const available = known;

    if (!worker) {
      worker = new Worker(new URL("../workers/predict.ts", import.meta.url), { type: "module" });

      worker.onmessage = ({ data }) => {
        if (data.request !== request) return;

        if (data.type === "error") {
          clear();
          predictionError.value = true;
          return;
        }

        restarts = 0;
        passes.value = data.passes ?? [];
        clusters.value = data.clusters ?? [];
        predictionError.value = false;
        checking.value = !!data.checking;
        calculating.value = !!data.pending;
      };

      const running = worker;

      worker.onerror = worker.onmessageerror = () => {
        if (worker !== running) return;
        worker.terminate();
        worker = undefined;
        known = new Set();
        trainsReady = false;
        clear();

        if (restarts++ === 0) {
          predict();
          return;
        }

        // Ignore provider replies and queued messages from the failed search.
        request++;
        predictionError.value = true;
      };
    }

    predictionError.value = false;
    calculating.value = true;

    const ids =
      purpose.value === "guide" || purpose.value === "sky"
        ? [selected.value]
        : [
            ...new Set([
              selected.value,
              ...featured,
              ...saved.value,
              39084,
              27424,
              25994,
              37849,
              43013,
              40697,
              39634,
              42063,
              41456,
              33591,
            ]),
          ];

    const range = purpose.value === "plan" ? days.value : 1;
    const trains = range === 1 && purpose.value === "plan";
    const pending = ids.filter((id) => id && !available.has(id));

    const send = (rows: RecordEntry[]) => {
      if (request !== token || !worker || !place.value) return;
      for (const row of rows) available.add(row.info.id);
      if (trains) trainsReady = true;

      worker.postMessage({
        type: "predict",
        request: token,
        rows,
        ids: ids.filter(Boolean),
        days: range,
        minimum: minimum.value,
        finder: finder.value,
        place: { ...place.value },
        time: Date.now(),
        trains,
      });
    };

    if (pending.length || (trains && !trainsReady)) {
      worker.postMessage({ request: token, type: "cancel" });
      supply(pending, trains && !trainsReady, send);
    } else send([]);
  }

  function replace(source?: TargetProvider) {
    worker?.terminate();
    worker = undefined;
    known = new Set();
    trainsReady = false;
    restarts = 0;
    supply = source;
    clear();
    predict();
  }

  watch(
    [place, minimum, selected],
    () => {
      chosen.value = null;
    },
    { flush: "sync" },
  );

  watch([purpose, selected, saved, place, days, minimum], () => {
    clear();
    predict();
  });

  watch(
    () => Math.floor(now.value / 60000),
    () => {
      if (purpose.value && !calculating.value) predict();
    },
  );

  return {
    state: {
      target,
      passes,
      clusters,
      minimum,
      days,
      chosen,
      checking,
      calculating,
      predictionError,
      predict,
    },
    replace,
  };
}
