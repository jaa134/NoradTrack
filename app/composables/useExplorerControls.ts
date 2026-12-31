import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick, type Ref } from "vue";
import type { useTracker, Mode, Panel } from "../stores/tracker";
import { views } from "../lib/views";

export function useExplorerControls(s: ReturnType<typeof useTracker>, isLaunching: Readonly<Ref<boolean>>) {
  const hiddenControls = ref(false),
    collapsed = ref(false),
    expanded = ref(false);
  const clean = computed(() => hiddenControls.value || s.cinematic || s.finder);
  const showFitEarth = computed(() => !s.moonFocus && !s.polarFocus && (s.mode === "Globe" || s.mode === "Map"));

  watch([() => s.mode, clean], () => {
    expanded.value = false;
  });

  let panelTrigger: HTMLElement | null = null;

  watch(
    () => s.panel,
    (panel) => {
      if (panel) {
        expanded.value = false;
      } else {
        const trigger = panelTrigger;
        panelTrigger = null;

        if (trigger && trigger !== document.body) {
          nextTick(() => {
            if (document.activeElement === document.body && trigger.isConnected) trigger.focus({ preventScroll: true });
          });
        }
      }
    },
  );

  function closeTimelineOutside(event: MouseEvent) {
    if (expanded.value && event.target instanceof Element && !event.target.closest("footer, .time-extra")) {
      expanded.value = false;
    }
  }

  function setTimeline(show: boolean) {
    if (show) s.panel = null;
    expanded.value = show;
  }

  function toggleClean() {
    s.panel = null;
    if (s.cinematic) s.cinematic = false;
    else hiddenControls.value = !hiddenControls.value;
  }

  const pass = computed(() => s.passWindow);

  function playPause() {
    if (!s.rate && pass.value && s.time >= pass.value.end.time) {
      s.playPass();
      return;
    }

    s.jump(s.time, s.rate ? 0 : 1);
  }

  function open(panel: Panel, trigger?: MouseEvent) {
    // Global shortcuts have no opener. Only return focus to the button that launched a panel.
    panelTrigger = trigger?.currentTarget instanceof HTMLElement ? trigger.currentTarget : null;
    s.panel = s.panel === panel ? null : panel;
    s.picking = false;
  }

  function onMode(mode: Mode) {
    expanded.value = false;
    s.changeMode(mode);
  }

  function handleKey(e: KeyboardEvent) {
    // The inert explorer blocks its own events, but window still receives shortcuts.
    if (isLaunching.value || e.defaultPrevented || e.isComposing) return;

    if (e.key === "Escape") {
      if (expanded.value) {
        expanded.value = false;
        document.querySelector<HTMLButtonElement>("footer .timestamp")?.focus({ preventScroll: true });
        return;
      }

      if (s.picking) {
        s.cancelPick();
        return;
      }

      if (!s.panel) s.polarFocus = false;
      s.panel = null;
      s.picking = false;
      s.finder = false;
      s.cinematic = false;
      expanded.value = false;
      hiddenControls.value = false;
      return;
    }

    if (
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      s.finder ||
      (e.target instanceof HTMLElement && e.target.closest("input,select,textarea,[contenteditable=true]"))
    )
      return;

    if (!s.cinematic && !s.panel && showFitEarth.value) {
      if (["+", "=", "-"].includes(e.key)) {
        e.preventDefault();
        s.zoomToken += e.key === "-" ? -1 : 1;
        return;
      }

      if (e.key === "Home") {
        e.preventDefault();
        s.homeToken++;
        return;
      }
    }

    if (!s.cinematic && !s.panel && !hiddenControls.value) {
      const v = views[Number(e.key) - 1];
      if (v) onMode(v[0]);

      if (e.code === "Space" && !(e.target instanceof HTMLElement && e.target.closest("button"))) {
        e.preventDefault();
        playPause();
      }

      if (e.key.toLowerCase() === "l") open("Layers");
      if (e.key.toLowerCase() === "t") open("Passes");
      if (e.key.toLowerCase() === "f" && s.place) s.openFinder();
      if (e.key.toLowerCase() === "b") collapsed.value = !collapsed.value;
    }

    if (e.key === "/") {
      e.preventDefault();
      s.panel = "Search";
      s.finder = false;
      s.cinematic = false;
      hiddenControls.value = false;
    }
  }

  onMounted(() => window.addEventListener("keydown", handleKey));
  onBeforeUnmount(() => window.removeEventListener("keydown", handleKey));
  return {
    clean,
    collapsed,
    expanded,
    showFitEarth,
    closeTimelineOutside,
    setTimeline,
    toggleClean,
    pass,
    playPause,
    open,
    onMode,
  };
}
