import { onMounted, onBeforeUnmount } from "vue";

// A background tab or a page put in the back/forward cache must release hardware too.
export function useDeviceSession(release: () => void) {
  function onVisibility() {
    if (document.hidden) release();
  }

  onMounted(() => {
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", release);
  });

  onBeforeUnmount(() => {
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pagehide", release);
    release();
  });
}
