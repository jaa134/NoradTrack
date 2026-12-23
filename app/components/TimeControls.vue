<script setup lang="ts">
  import { passMarks } from "../lib/display";
  import {
    PhPlay,
    PhPause,
    PhCaretDown,
    PhCaretUp,
    PhArrowCounterClockwise,
    PhClockCounterClockwise,
  } from "@phosphor-icons/vue";
  import { useTracker } from "../stores/tracker";

  defineProps<{ clean: boolean }>();
  const expanded = defineModel<boolean>("expanded", { required: true });
  const emit = defineEmits<{ toggle: [] }>();

  const s = useTracker();
  const popup = ref<HTMLElement>();

  function toggleDatePicker(event: MouseEvent) {
    expanded.value = !expanded.value;

    if (event.detail === 0) {
      nextTick(() => {
        const buttons = popup.value?.querySelector(".day-buttons");
        const current =
          buttons?.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ?? buttons?.querySelector("button");
        current?.focus({ preventScroll: true });
      });
    }
  }

  function playDay() {
    expanded.value = false;
    s.dayLapse();
  }

  function goLive() {
    expanded.value = false;
    s.realtime();
  }

  const pass = computed(() => s.passWindow);

  const days = Array.from({ length: 8 }, (_, i) => i);
  const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric" });
  const localDay = (time: number) => new Date(time).toDateString();
  const today = computed(() => new Date(s.now).setHours(0, 0, 0, 0));
  const selectedDay = computed(() => localDay(s.time));

  const dayOptions = computed(() => {
    const start = new Date(today.value);
    return days.map((offset) => {
      const date = new Date(start);
      date.setDate(start.getDate() + offset);
      return { offset, value: localDay(date.getTime()), label: offset ? dayFormat.format(date) : "Today" };
    });
  });

  function selectDay(offset: number) {
    const date = new Date(s.now);
    date.setDate(date.getDate() + offset);
    s.passWindow = null;
    s.jump(date.getTime());
  }

  const rates = computed(() => [...new Set([-60, -10, 1, 10, 60, 300, 1440, s.rate || 1])].sort((a, b) => a - b));
  const offset = computed(() => Math.round((s.time - s.now) / 60000));
  const date = computed(() => new Date(s.time).toLocaleDateString(undefined, { month: "short", day: "numeric" }));
  const zoneFmt = new Intl.DateTimeFormat(undefined, { timeZoneName: "short" });

  const clockZone = computed(
    () => zoneFmt.formatToParts(new Date(s.time)).find((e) => e.type === "timeZoneName")?.value,
  );

  const marks = computed(() => (pass.value ? passMarks(pass.value) : []));
</script>

<template>
  <div
    v-if="expanded && !clean && !s.panel"
    ref="popup"
    class="time-extra glass"
    role="group"
    aria-label="Timeline dates and jumps"
  >
    <div class="day-buttons">
      <button
        v-for="day in dayOptions"
        :key="day.value"
        :aria-pressed="selectedDay === day.value"
        @click="selectDay(day.offset)"
      >
        {{ day.label }}
      </button>
    </div>

    <div class="time-actions">
      <button @click="s.jump(s.time - 3600000)">−1 h</button>
      <button @click="playDay">Play a day · 60s</button>
      <button @click="s.jump(s.time + 3600000)">+1 h</button>
    </div>
  </div>

  <footer
    v-show="!clean"
    class="glass"
    :class="{ previewing: pass }"
  >
    <button
      class="live"
      :aria-label="s.live ? 'Live' : 'Go live'"
      :class="{ on: s.live }"
      title="Return to live time"
      @click="goLive"
    >
      <span class="status-dot" />
      {{ s.live ? "Live" : "Go live" }}
    </button>

    <button
      class="timestamp"
      :aria-expanded="expanded"
      :title="expanded ? 'Collapse timeline' : 'Expand timeline'"
      @click="toggleDatePicker"
    >
      <span class="sr-only">{{ expanded ? "Collapse timeline" : "Expand timeline" }}</span>
      <strong>{{ s.clockText }}</strong>

      <small>
        <span
          v-if="!s.live"
          class="preview-dot"
          :class="{ paused: !s.rate }"
          >{{ s.rate ? "Preview" : "Paused" }}</span
        >
        <span class="clock-date"
          >{{ date }} <span>· {{ clockZone }}</span></span
        >
        <component
          :is="expanded ? PhCaretDown : PhCaretUp"
          size="11"
        />
      </small>
    </button>

    <div class="playback">
      <button
        v-if="pass"
        class="replay"
        aria-label="Replay pass"
        @click="s.playPass()"
      >
        <PhArrowCounterClockwise size="16" />
        Replay
      </button>
      <button
        v-else
        class="icon"
        title="Back 10 minutes"
        aria-label="Back ten minutes"
        @click="s.jump(s.time - 600000)"
      >
        <PhClockCounterClockwise />
      </button>

      <button
        class="play icon"
        :aria-label="s.rate ? 'Pause' : 'Play'"
        @click="emit('toggle')"
      >
        <component
          :is="s.rate ? PhPause : PhPlay"
          weight="fill"
        />
      </button>

      <select
        :value="s.rate || 1"
        aria-label="Playback speed"
        @change="s.jump(s.time, Number(($event.target as HTMLSelectElement).value))"
      >
        <option
          v-for="speed in rates"
          :key="speed"
          :value="speed"
        >
          {{ speed }}×
        </option>
      </select>
    </div>

    <div
      v-if="pass"
      class="scrub pass-range"
    >
      <input
        type="range"
        :min="pass.start.time"
        :max="pass.end.time"
        step="1"
        aria-label="Pass time"
        :aria-valuetext="s.clockText"
        :value="s.time"
        @input="s.jump(Number(($event.target as HTMLInputElement).value))"
      />

      <div class="ticks">
        <button
          v-for="mark in marks"
          :key="mark.time"
          :aria-pressed="s.time === mark.time"
          @click="s.jump(mark.time)"
        >
          <span>
            {{ mark.label }}
          </span>
          <strong>{{ mark.text }}</strong>
        </button>
      </div>
    </div>
    <div
      v-else
      class="scrub"
    >
      <input
        type="range"
        min="-1440"
        :max="expanded || offset > 1440 ? 11520 : 1440"
        step="1"
        aria-label="Time relative to now in minutes"
        :value="offset"
        @input="s.jump(s.now + Number(($event.target as HTMLInputElement).value) * 60000)"
      />

      <div
        class="ticks"
        :class="{ week: expanded || offset > 1440 }"
      >
        <template v-if="expanded || offset > 1440">
          <span>−1d</span>
          <button @click="goLive">Now</button>
          <span>+3d</span>
          <span>+5d</span>
          <span>+8d</span>
        </template>
        <template v-else>
          <span>−24h</span>
          <span>−12h</span>
          <button @click="goLive">Now</button>
          <span>+12h</span>
          <span>+24h</span>
        </template>
      </div>
    </div>

    <button
      v-if="pass"
      class="icon return"
      aria-label="Show full timeline"
      title="Full timeline"
      @click="s.passWindow = null"
    >
      <PhClockCounterClockwise />
    </button>
  </footer>
</template>
