import { computed, ref, watch } from "vue";

const storage = "noradtrack.preferences.v1";

export function preferenceState() {
  const saved = ref<number[]>([]);
  const style = ref<"Earth" | "Atlas">("Earth");

  const showPath = ref(true);
  const showSun = ref(true);
  const showClouds = ref(true);
  const rideLabels = ref(true);
  const showStars = ref(true);
  const showLines = ref(true);

  const power = ref(false);
  const haptics = ref(false);

  const earthFX = ref({
    atmosphere: true,
    volume: true,
    exposure: true,
    terrain: true,
    aurora: true,
    lightning: false,
    quality: "Auto" as "Auto" | "Light" | "High",
  });

  const dataSaver =
    typeof navigator !== "undefined" &&
    !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  const lightGraphics = computed(
    () => power.value || earthFX.value.quality === "Light" || (earthFX.value.quality === "Auto" && dataSaver),
  );

  function restore() {
    try {
      const prefs = JSON.parse(localStorage.getItem(storage) || "{}");

      if (Array.isArray(prefs.saved)) {
        const ids = prefs.saved.filter(
          (id: unknown): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0,
        );
        saved.value = [...new Set<number>(ids)];
      }

      power.value = prefs.power === true;
      haptics.value = prefs.haptics === true;
      if (prefs.style === "Atlas") style.value = "Atlas";

      showPath.value = prefs.path !== false;
      showSun.value = prefs.sun !== false;
      showClouds.value = prefs.clouds !== false;
      showLines.value = prefs.lines !== false;
      rideLabels.value = prefs.rideLabels !== false;
      showStars.value = prefs.stars !== false;

      const fx = prefs.earthFX;

      if (fx) {
        for (const key of ["atmosphere", "volume", "exposure", "terrain", "aurora", "lightning"] as const) {
          if (typeof fx[key] === "boolean") earthFX.value[key] = fx[key];
        }

        if (["Auto", "Light", "High"].includes(fx.quality)) earthFX.value.quality = fx.quality;
      }
    } catch {
      // Keep the defaults when storage is blocked or the saved settings are invalid.
    }
  }

  watch(
    [power, haptics, saved, style, showPath, showSun, showClouds, rideLabels, showStars, showLines, earthFX],
    () => {
      try {
        localStorage.setItem(
          storage,
          JSON.stringify({
            power: power.value,
            haptics: haptics.value,
            saved: saved.value,
            style: style.value,
            path: showPath.value,
            sun: showSun.value,
            clouds: showClouds.value,
            rideLabels: rideLabels.value,
            lines: showLines.value,
            stars: showStars.value,
            earthFX: earthFX.value,
          }),
        );
      } catch {
        // Preferences still apply for this session if the browser cannot save them.
      }
    },
    { deep: true },
  );

  return {
    restore,
    power,
    haptics,
    earthFX,
    lightGraphics,
    rideLabels,
    showStars,
    showLines,
    showSun,
    showClouds,
    showPath,
    style,
    saved,
  };
}
