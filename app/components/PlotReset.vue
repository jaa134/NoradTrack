<script setup lang="ts">
  import { PhCornersOut } from "@phosphor-icons/vue";
  import { computed } from "vue";

  const props = defineProps<{ zoom: number }>();
  defineEmits<{ reset: [] }>();

  const level = computed(() => Number(props.zoom.toFixed(1)) + "×");
</script>

<template>
  <button
    v-if="zoom > 1"
    class="tools plot-tool plot-reset glass"
    :aria-label="'Reset zoom · ' + level"
    title="Reset zoom"
    @click="$emit('reset')"
  >
    <PhCornersOut :size="16" />
    {{ level }}
  </button>
</template>
