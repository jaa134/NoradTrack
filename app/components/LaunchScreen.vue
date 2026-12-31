<script setup lang="ts">
  import { watchEffect } from "vue";

  const props = defineProps<{ ready: boolean }>();
  const emit = defineEmits<{ finish: [] }>();

  const maxWaitMs = 5_000;
  const finish = () => emit("finish");

  watchEffect((onCleanup) => {
    if (props.ready) return finish();

    // On slow connections the catalog keeps loading in the explorer.
    const timeout = setTimeout(finish, maxWaitMs);
    onCleanup(() => clearTimeout(timeout));
  });
</script>

<!-- Nuxt renders the same markup before JavaScript loads. -->
<template src="../spa-loading-template.html"></template>
