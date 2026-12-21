<script setup lang="ts">
  import { computed, useId } from "vue";
  import { PhCaretDown } from "@phosphor-icons/vue";
  import { useTracker } from "../stores/tracker";

  const props = defineProps<{ label: string; hint: string }>();
  const s = useTracker();
  const open = computed(() => s.layerSections.includes(props.label));
  const id = useId();

  function toggle() {
    s.layerSections = open.value
      ? s.layerSections.filter((name) => name !== props.label)
      : [...s.layerSections, props.label];
  }
</script>

<template>
  <section class="layer-set">
    <button
      class="layer-heading"
      :aria-controls="id"
      :aria-expanded="open"
      @click="toggle"
    >
      <slot name="icon" />
      <span>
        {{ label }}
        <small>{{ hint }}</small>
      </span>
      <PhCaretDown />
    </button>

    <div
      v-show="open"
      :id="id"
      class="layer-content"
    >
      <slot v-if="open" />
    </div>
  </section>
</template>
