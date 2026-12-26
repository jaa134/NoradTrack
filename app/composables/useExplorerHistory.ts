import { computed, onBeforeUnmount, onMounted, watch } from "vue";
import { buildExplorerUrl, parseExplorerUrl } from "../lib/explorerUrl";
import type { useTracker } from "../stores/tracker";

const scrubDelayMs = 180;

export function useExplorerHistory(tracker: ReturnType<typeof useTracker>) {
  if (typeof window === "undefined") return;

  const router = useRouter();

  // Subscribe to the clock only while paused. Playing time is sampled when
  // the user navigates, so normal clock ticks never update the address bar.
  const pausedAt = computed(() => (tracker.rate === 0 ? tracker.time : undefined));

  function historyState() {
    return {
      view: tracker.mode,
      satellite: tracker.selected,
      live: tracker.live,
      pausedAt: pausedAt.value,
    };
  }

  function restoreFromUrl() {
    const { view, satellite, at } = parseExplorerUrl(new URL(location.href));

    tracker.cinematic = false;
    tracker.passWindow = null;

    if (satellite !== tracker.selected) tracker.select(satellite, false);

    const overlayOpen = tracker.panel !== null || tracker.finder || tracker.picking;
    if (view !== tracker.mode || overlayOpen) tracker.changeMode(view);

    if (at === undefined && !tracker.live) tracker.realtime();
    if (at !== undefined && at !== pausedAt.value) tracker.jump(at);
  }

  function updateUrl(method: "push" | "replace") {
    const url = buildExplorerUrl(location.href, {
      view: tracker.mode,
      satellite: tracker.selected,
      at: tracker.live ? undefined : tracker.time,
    });

    if (url.href === location.href) return;
    void router[method](url.pathname + url.search + url.hash);
  }

  function syncUrl() {
    // A quick pause can supersede an unfinished tab change. Compare with the
    // address bar so the new tab still gets its own history entry.
    const { view, satellite } = parseExplorerUrl(new URL(location.href));
    const selectionChanged = satellite !== tracker.selected;

    // Correct an unknown ID in place so Back cannot revisit the bad link.
    if (selectionChanged && satellite > 0 && tracker.isReady && !tracker.byID.has(satellite)) {
      return updateUrl("replace");
    }

    updateUrl(selectionChanged || view !== tracker.mode ? "push" : "replace");
  }

  function watchNavigation() {
    watch(historyState, (current, previous, onCleanup) => {
      const scrubbing =
        previous.view === current.view &&
        previous.satellite === current.satellite &&
        previous.pausedAt !== undefined &&
        current.pausedAt !== undefined;

      if (!scrubbing) return syncUrl();

      const timer = window.setTimeout(syncUrl, scrubDelayMs);
      onCleanup(() => clearTimeout(timer));
    });
  }

  // Restore before Vue renders the tab bar or loads the initial view.
  restoreFromUrl();
  if (location.protocol === "file:") return;

  onMounted(() => {
    updateUrl("replace");
    watchNavigation();
    window.addEventListener("popstate", restoreFromUrl);
  });

  onBeforeUnmount(() => window.removeEventListener("popstate", restoreFromUrl));
}
