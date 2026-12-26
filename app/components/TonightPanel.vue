<script setup lang="ts">
  import { ref, computed, watch, nextTick } from "vue";
  import { satelliteName, locationLabel, clock } from "../lib/display";
  import { PhArrowRight, PhCalendarPlus, PhCrosshair, PhMapPin, PhPlay, PhMoonStars } from "@phosphor-icons/vue";
  import { useTracker } from "../stores/tracker";
  import { useSightings } from "../composables/useSightings";
  import { compass } from "../lib/orbit";
  import { endLabel, assess, calendarFile, countdown, type Sighting } from "../lib/planner";

  const s = useTracker();

  const { tab, single, filter, day, active, localDay, dates, old, sec, night, upcoming, ranked, next, pick } =
    useSightings(s);

  const name = (p: Sighting) =>
    p.train ? "Starlink train · " + p.train.length : satelliteName(p.id, s.byID.get(p.id)?.name);

  function preview(p: Sighting) {
    if (!s.mask.some((i) => s.catalogue[i]?.id === p.id)) s.group = "all";
    s.previewPass(p);
  }

  function guide(p: Sighting) {
    s.select(p.id, false);
    s.realtime();
    s.openFinder(p);
  }

  function remind(p: Sighting) {
    const link = document.createElement("a");
    const url = URL.createObjectURL(
      new Blob([calendarFile(p, name(p), s.now)], { type: "text/calendar;charset=utf-8" }),
    );
    link.href = url;
    link.download = "NoradTrack-" + p.id + ".ics";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  function duration(p: Sighting) {
    const t = Math.round((p.end.time - p.start.time) / 1000);
    return Math.floor(t / 60) + "m " + (t % 60) + "s";
  }

  function forecastSummary(p: Sighting) {
    if (!p.visible) return "Outside viewing filters";

    const { light, magnitude } = assess(p, s.place!);
    return `${light} · est. mag ${magnitude.toFixed(1)} · ${endLabel(p)}`;
  }

  const card = ref<HTMLElement>();
  const axis = ref<HTMLElement>();
  const choices = ref<HTMLElement>();
  const width = ref(280);
  const openGroup = ref<number | null>(null);

  watch(axis, (el, _, cleanup) => {
    openGroup.value = null;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      width.value = el.clientWidth;
    });
    observer.observe(el);
    cleanup(() => observer.disconnect());
  });

  const groups = computed(() => {
    const interval = night.value;
    if (!interval) return [];
    const result: { center: number; passes: Sighting[] }[] = [];
    const ordered = ranked.value.map(({ p }) => p).sort((a, b) => a.peak.time - b.peak.time);

    for (const p of ordered) {
      const x = (width.value * (p.peak.time - interval.start)) / (interval.end - interval.start);
      const center = Math.max(22, Math.min(width.value - 22, x));
      const prev = result.at(-1);
      if (prev && center - prev.center < 44) prev.passes.push(p);
      else result.push({ center, passes: [p] });
    }

    return result;
  });

  const expanded = computed(() =>
    groups.value.find((g) => g.passes.length > 1 && g.passes[0]?.peak.time === openGroup.value),
  );

  function selectGroup(passes: Sighting[]) {
    const first = passes[0]!;
    if (passes.length === 1) void selectMember(first);
    else openGroup.value = openGroup.value === first.peak.time ? null : first.peak.time;
  }

  watch(choices, (list) => list?.firstElementChild?.scrollIntoView({ block: "nearest" }));

  async function selectMember(p: Sighting) {
    active.value = p;
    openGroup.value = null;
    await nextTick();
    axis.value?.querySelector<HTMLButtonElement>("[aria-pressed=true]")?.focus({ preventScroll: true });
    card.value?.scrollIntoView({ block: "nearest" });
  }
</script>

<template>
  <button
    ref="site"
    class="site-pick"
    @click="s.panel = 'Location'"
  >
    <PhMapPin />
    {{ locationLabel(s.place!) }}
    <span v-if="s.place?.elevation">· {{ s.place.elevation }} m</span>
    <PhArrowRight />
  </button>

  <div class="tonight-tabs">
    <button
      v-for="t in ['Tonight', 'Next 24 hours', '7 days'] as const"
      :key="t"
      :aria-pressed="tab === t"
      @click="tab = t"
    >
      {{ t }}
    </button>
  </div>

  <label class="row">
    Minimum elevation
    <select
      v-model.number="s.minimum"
      aria-label="Minimum elevation"
    >
      <option
        v-for="e in [5, 10, 15, 20, 25, 30, 45, 60]"
        :key="e"
        :value="e"
      >
        {{ e }}°
      </option>
    </select>
  </label>

  <p
    v-if="s.cached"
    class="warning forecast-note"
  >
    Using the last saved catalog.
  </p>

  <p
    v-if="s.stale"
    class="warning forecast-note"
  >
    Orbit data may be outdated. Times are approximate.
  </p>

  <PanelStatus
    v-if="s.predictionError"
    message="Could not calculate passes."
    retry="Retry predictions"
    @retry="s.predict()"
  />
  <template v-else-if="tab === 'Tonight'">
    <button
      v-if="next"
      class="next-up"
      @click="active = next"
    >
      <span>Next · {{ name(next) }}</span>
      <b>{{ countdown(next.start.time - sec) }}</b>
    </button>

    <div
      v-if="pick"
      ref="card"
      class="sky-pick"
    >
      <small>
        <PhMoonStars size="16" />
        {{ pick === ranked[0] ? "Best opportunity" : "Viewing opportunity" }}
      </small>
      <strong>{{ name(pick.p) }}</strong>
      <div>{{ clock(pick.p.start.time) }} – {{ clock(pick.p.end.time) }} · {{ duration(pick.p) }}</div>

      <div class="bearing-line">
        <div>
          {{ compass(pick.p.start.az) }}
          <small>Start</small>
        </div>
        <span></span>
        <div>
          {{ Math.round(pick.p.peak.el) }}° {{ compass(pick.p.peak.az) }}
          <small>Peak · {{ clock(pick.p.peak.time) }}</small>
        </div>
        <span></span>
        <div>
          {{ compass(pick.p.end.az) }}
          <small>End</small>
        </div>
      </div>

      <div class="brightness">{{ pick.light }} · est. magnitude {{ pick.magnitude.toFixed(1) }}</div>

      <small
        v-if="old(pick.p)"
        class="warning"
      >
        Older orbit · check the timing again before heading out.
      </small>
      <small
        v-else-if="pick.light === 'Faint'"
        class="warning"
      >
        Faint target · may need binoculars in a dark sky.
      </small>

      <small>{{ endLabel(pick.p) }} · {{ clock(pick.p.end.time) }}</small>
      <small v-if="pick.p.train">Possible group. Times and preview follow the first satellite.</small>

      <div class="tour-actions">
        <button
          class="primary"
          @click="preview(pick.p)"
        >
          <PhPlay weight="fill" />
          Preview
        </button>

        <button
          title="Open live finder"
          aria-label="Find in live finder"
          @click="guide(pick.p)"
        >
          <PhCrosshair />
          Find
        </button>

        <button
          v-if="pick.p.start.time > s.now"
          title="Save calendar reminder"
          aria-label="Save calendar reminder"
          @click="remind(pick.p)"
        >
          <PhCalendarPlus />
        </button>
      </div>
    </div>

    <p v-if="!night">No civil darkness here in the next 24 hours. Try the full pass list.</p>
    <p v-else-if="!pick && !s.calculating">
      No matching sightings for this night. Try the full pass list or add a favorite.
    </p>

    <PanelStatus
      v-if="s.calculating"
      compact
      class="train-status"
      :message="s.checking ? 'Checking recent Starlink groups…' : 'Calculating passes…'"
    />

    <template v-if="night && ranked.length">
      <div
        ref="axis"
        class="night-axis"
      >
        <button
          v-for="{ center, passes } in groups"
          :key="passes[0]!.peak.time"
          :aria-label="
            passes.length > 1
              ? passes.length + ' sightings from ' + clock(passes[0]!.peak.time)
              : name(passes[0]!) + ' at ' + clock(passes[0]!.peak.time)
          "
          :aria-pressed="passes.some((p) => p === pick?.p)"
          :aria-expanded="passes.length > 1 ? passes === expanded?.passes : undefined"
          :style="{ left: center + 'px' }"
          @click="selectGroup(passes)"
        >
          <b v-if="passes.length > 1">{{ passes.length }}</b>
          <i
            v-else
            :style="{ height: 14 + passes[0]!.peak.el * 0.25 + 'px' }"
          ></i>
        </button>
      </div>

      <div class="ticks">
        <span>{{ clock(night.start) }}</span>
        <span>Night · device time</span>
        <span>{{ clock(night.end) }}</span>
      </div>

      <div
        v-if="expanded"
        ref="choices"
        class="night-choices"
      >
        <button
          v-for="p in expanded.passes"
          :key="p.id + '-' + p.start.time"
          :aria-pressed="p === pick?.p"
          @click="selectMember(p)"
        >
          <span>{{ name(p) }}</span>
          <span>{{ clock(p.peak.time) }} · {{ Math.round(p.peak.el) }}°</span>
        </button>
      </div>

      <h3>Ranked sightings · {{ ranked.length }}</h3>

      <div
        v-for="{ p, light, magnitude } in ranked"
        :key="p.id + '-' + p.start.time"
        class="forecast-entry"
      >
        <button
          class="pass"
          @click="preview(p)"
        >
          <strong>
            {{ name(p) }}
            <PhPlay />
          </strong>
          <span>
            {{ clock(p.start.time) }} · {{ compass(p.start.az) }} → {{ compass(p.end.az) }} ·
            {{ Math.round(p.peak.el) }}° up
          </span>
          <small>{{ duration(p) }} · {{ light }} · est. mag {{ magnitude.toFixed(1) }}</small>
        </button>
      </div>
    </template>

    <small
      v-if="!s.calculating && !ranked.some((a) => a.p.train)"
      class="train-status"
    >
      No likely Starlink train found for this night.
    </small>

    <p class="forecast-note">
      Times use your device clock. Rankings weigh height in the sky, duration, darkness and estimated brightness. Tap a
      marker to inspect a sighting or a number to choose among nearby times. The calendar button saves a 10-minute
      reminder.
    </p>

    <details>
      <summary>What counts as a sighting?</summary>

      <p>
        Selected, saved and featured objects in low orbit must be sunlit and at least {{ s.minimum }}° up with the Sun
        at least 6° below your horizon. Weather and obstructions can still affect visibility.
      </p>

      <p>
        <strong>Magnitude (mag)</strong> measures how bright a satellite appears from your location. Lower numbers mean
        brighter objects. A satellite at magnitude −1 looks brighter than one at magnitude 2.
      </p>

      <p>
        We estimate brightness at the peak of each pass using distance, lighting angle, shadow and assumed size.
        Reflections and uncertainty about a satellite’s size can change the result by several magnitudes.
      </p>

      <p>
        Three recent cataloged Starlink launches are checked for groups of at least three satellites crossing along
        similar paths within 45 seconds of each other. Trains are candidates and may have dispersed.
      </p>
    </details>
  </template>
  <template v-else>
    <label class="row">
      Possible sightings only
      <input
        v-model="filter"
        type="checkbox"
      />
    </label>

    <label
      v-if="s.selectedInfo"
      class="row"
    >
      Only {{ satelliteName(s.selected, s.selectedInfo.name) }}
      <input
        v-model="single"
        type="checkbox"
      />
    </label>

    <label
      v-if="s.days === 7"
      class="row"
    >
      Day
      <select
        v-model="day"
        aria-label="Forecast day"
      >
        <option value="">All days</option>

        <option
          v-for="d in dates"
          :key="d"
          :value="d"
        >
          {{ d }}
        </option>
      </select>
    </label>

    <p class="forecast-note">Selected, saved and featured satellites · Device time</p>
    <small v-if="s.days === 7">
      Lower magnitudes are brighter. These are rough estimates. Later times are less certain. Check again before you go
      out.
    </small>
    <PanelStatus
      v-if="s.calculating"
      compact
      :message="upcoming.length ? 'Updating pass predictions…' : 'Calculating passes…'"
    />
    <PanelStatus
      v-else-if="!upcoming.length"
      message="No matching passes. Change the filter or add favorites."
    />

    <article
      v-for="p in upcoming"
      :key="p.id + '-' + p.start.time"
      class="forecast-entry"
    >
      <button
        class="pass"
        @click="preview(p)"
      >
        <strong>
          {{ name(p) }}
          <PhPlay />
        </strong>
        <span>{{ localDay(p.start.time) }} · {{ clock(p.start.time) }} – {{ clock(p.end.time) }}</span>
        <small>
          {{ compass(p.start.az) }} → {{ compass(p.peak.az) }} {{ Math.round(p.peak.el) }}° at
          {{ clock(p.peak.time) }} → {{ compass(p.end.az) }}
        </small>

        <small>{{ forecastSummary(p) }}{{ old(p) ? " · Older orbit" : "" }}</small>
      </button>

      <div
        v-if="p.visible"
        class="forecast-actions"
      >
        <button @click="guide(p)">
          <PhCrosshair />
          Find
        </button>

        <button
          v-if="p.start.time > s.now"
          @click="remind(p)"
        >
          <PhCalendarPlus />
          Remind me
        </button>
      </div>
    </article>
  </template>
</template>
