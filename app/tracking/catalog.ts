import type { PropagationWorker, FrameReply } from "../types/workers";
import {
  catalogLimits,
  catalogStamp,
  downloadCatalog,
  readSnapshot,
  saveSnapshot,
  type CatalogStamp,
} from "../lib/catalogPolicy";
import type { TargetProvider } from "./forecast";
import { ref, watch, type Ref } from "vue";
import { featured, type Place, type Frame, type Sample, type ObjectInfo, type Group, type Pass } from "../lib/orbit";
import type { Mode } from "../stores/tracker";

type Inputs = {
  minimum: Ref<number>;
  mode: Ref<Mode>;
  finder: Ref<boolean>;
  finderPass: Ref<Pass | null>;
  showPath: Ref<boolean>;
  time: Ref<number>;
  rate: Ref<number>;
  power: Ref<boolean>;

  saved: Ref<number[]>;
  selected: Ref<number>;
  place: Ref<Place | null>;
  group: Ref<Group>;
  mask: Ref<number[]>;
  byID: Ref<Map<number, ObjectInfo & { index: number }>>;
  catalogue: Ref<ObjectInfo[]>;
  selectedInfo: Ref<ObjectInfo | undefined>;

  path: Ref<Sample[]>;
  skyArc: Ref<Sample[]>;
  data: Ref<Frame | null>;

  epoch: Ref<number>;
  error: Ref<string>;
  isReady: Ref<boolean>;
};

export function catalogFeed(inputs: Inputs, replace: (source?: TargetProvider) => void) {
  const {
    mode,
    finder,
    finderPass,
    time,
    rate,
    power,

    saved,
    selected,
    place,
    group,
    mask,
    byID,
    catalogue,
    selectedInfo,

    path,
    skyArc,
    data,

    epoch,
    error,
    isReady,
  } = inputs;

  let worker: PropagationWorker | undefined;
  let session = 0;
  let busy = false;

  let csv = "";
  let lastSent = 0;
  let generation = 0;

  const ready = () => !!worker && isReady.value;

  function post() {
    if (!ready() || busy || document.hidden) return;
    busy = true;
    lastSent = time.value;

    const compact = mode.value === "Sky" || mode.value === "Ride";
    const ids = finder.value ? [selected.value, ...featured, ...saved.value] : [selected.value];
    const single = ids.map((id) => byID.value.get(id)?.index).filter((i): i is number => i !== undefined);
    const indices = compact
      ? [...new Set(single)]
      : group.value !== "all"
        ? [...new Set([...mask.value, ...single])]
        : undefined;

    const pass = finderPass.value;
    const sky = mode.value === "Sky" && inputs.showPath.value;

    worker!.postMessage({
      type: "frame",
      indices,
      compact,
      sky: pass ? { start: pass.start.time, end: pass.end.time } : sky,
      path: !compact && mode.value !== "Radar",
      radar: mode.value === "Radar",
      minimum: inputs.minimum.value,
      smooth: !compact && !power.value && Math.abs(rate.value) > 1 && Math.abs(rate.value) <= 60,
      interpolate: !compact && mode.value !== "Radar" && !power.value && rate.value === 1,
      generation,
      time: time.value,
      id: selected.value,
      place: place.value ? { ...place.value } : null,
    });
  }

  let pending: PropagationWorker | undefined, transfer: AbortController | undefined;
  let cancelPending: (() => void) | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let failures = 0,
    crashes = 0;
  const checkedAt = ref(0),
    cached = ref(false),
    progress = ref("Loading orbit catalog…");

  const retryLater = () => {
    clearTimeout(retry);
    retry = setTimeout(load, Math.min(catalogLimits.maxRetryMs, catalogLimits.retryMs * 2 ** failures++));
  };

  function offline() {
    cached.value = true;
    if (!isReady.value)
      error.value = csv ? "Could not calculate satellite positions." : "Could not load the satellite catalog.";
    retryLater();
  }

  function receive(message: FrameReply) {
    busy = false;
    crashes = 0;

    if (message.generation !== generation || message.result.id !== selected.value) {
      post();
      return;
    }

    if (Math.abs(message.result.time - time.value) > Math.max(5000, Math.abs(rate.value) * 2000)) {
      // A fixed pass is sent once per generation and remains valid across clock jumps.
      if (finderPass.value && message.sky) skyArc.value = message.sky;
      post();
      return;
    }

    if (message.sky) skyArc.value = message.sky;
    data.value = message.result;
    if (message.arc) path.value = message.arc;
    if (!rate.value && message.result.time !== time.value) post();
  }

  function install(text: string, token: number, previous?: CatalogStamp, backup = false, persist = !backup) {
    if (token !== session) return Promise.resolve(false);
    if (!text.startsWith("OBJECT_NAME,") || text.length < 4000) throw new Error("Catalog is incomplete");
    progress.value = "Checking orbital records…";
    return new Promise<boolean>((resolve, reject) => {
      let targets: Parameters<TargetProvider>[2] | undefined,
        targetToken = 0;
      const next: PropagationWorker = new Worker(new URL("../workers/propagation.ts", import.meta.url), {
        type: "module",
      });
      cancelPending?.();
      pending = next;
      const deadline = setTimeout(failed, catalogLimits.parseMs);

      cancelPending = () => {
        clearTimeout(deadline);
        next.terminate();
        pending = undefined;
        cancelPending = undefined;
        resolve(false);
      };

      function failed() {
        clearTimeout(deadline);
        next.terminate();

        if (next === worker) {
          worker = undefined;
          isReady.value = busy = false;
          // A crashed worker can restart from the validated copy without making a request.
          if (!pending && csv && crashes++ === 0) {
            progress.value = "Restoring positions…";
            const restart = session;

            install(csv, restart, undefined, cached.value).catch(() => {
              if (session === restart) offline();
            });
          } else if (!pending) offline();
        } else {
          if (next === pending) {
            pending = undefined;
            cancelPending = undefined;
          }

          reject(new Error("Catalog processing failed"));
        }
      }

      next.onerror = failed;
      next.onmessageerror = failed;

      next.onmessage = ({ data: message }) => {
        if (message.type === "error") {
          failed();
          return;
        }

        if (message.type === "targets") {
          if (next === worker && targetToken === message.token) targets?.(message.rows);
          return;
        }

        if (message.type !== "ready") {
          if (next === worker) receive(message);
          return;
        }

        clearTimeout(deadline);

        if (token !== session || pending !== next) {
          next.terminate();
          resolve(false);
          return;
        }

        let stamp: CatalogStamp;

        try {
          stamp = catalogStamp(message.objects, previous);
        } catch {
          failed();
          return;
        }

        pending = undefined;
        cancelPending = undefined;
        worker?.terminate();
        worker = next;
        busy = false;
        csv = text;
        generation++;
        data.value = null;
        path.value = [];
        skyArc.value = [];
        catalogue.value = message.objects;
        epoch.value = stamp.epoch;
        if (!selectedInfo.value && selected.value) selected.value = byID.value.has(25544) ? 25544 : 0;
        isReady.value = true;
        cached.value = backup;
        error.value = "";
        progress.value = "Calculating positions…";
        post();

        replace((ids, trains, ready) => {
          targets = ready;
          next.postMessage({ type: "targets", ids, trains, token: ++targetToken });
        });

        if (persist) void saveSnapshot(text, stamp);
        resolve(true);
      };

      next.postMessage({ type: "load", csv: text });
    });
  }

  async function load() {
    cancelPending?.();
    const token = ++session;
    clearTimeout(retry);
    transfer?.abort();
    const controller = (transfer = new AbortController());
    const timeout = setTimeout(() => controller.abort(), catalogLimits.fetchMs);
    error.value = "";
    progress.value = "Loading orbit catalog…";
    const saved = isReady.value ? undefined : readSnapshot();

    try {
      const [text, copy] = await Promise.all([downloadCatalog(controller.signal), saved]);
      if (token !== session) return;

      if (!ready() || text !== csv) {
        const previous = epoch.value
          ? { epoch: epoch.value, count: catalogue.value.length }
          : copy && { epoch: copy.epoch, count: copy.count };
        if (!(await install(text, token, previous, false, copy?.text !== text))) return;
      }

      if (token === session) {
        checkedAt.value = Date.now();
        cached.value = false;
        failures = 0;
      }
    } catch {
      if (token !== session) return;
      const copy = await saved;
      if (token !== session) return;

      if (!ready() && (copy || csv)) {
        try {
          await install(csv || copy!.text, token, undefined, true);
        } catch {
          /* Show retry below. */
        }
      }

      if (token === session) offline();
    } finally {
      clearTimeout(timeout);
    }
  }

  function reconnect() {
    if (cached.value || error.value) void load();
  }

  watch(
    [
      selected,
      place,
      mode,
      group,
      finder,
      saved,
      power,
      inputs.minimum,
      () => mode.value === "Sky" && inputs.showPath.value,
      () => finderPass.value?.start.time,
      () => finderPass.value?.end.time,
    ],
    () => {
      path.value = [];
      skyArc.value = [];
      generation++;
      lastSent = -1;
      post();
    },
  );

  return {
    post,
    load,
    sent: () => lastSent,
    cached,
    checkedAt,
    progress,
    reconnect,

    stop() {
      ++session;
      clearTimeout(retry);
      transfer?.abort();
      cancelPending?.();
      worker?.terminate();

      worker = undefined;
      busy = false;
      csv = "";
      isReady.value = false;
    },
  };
}
