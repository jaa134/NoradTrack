<script setup lang="ts">
  defineProps<{ message: string; retry?: string; compact?: boolean }>();
  defineEmits<{ retry: [] }>();
</script>

<template>
  <component
    :is="compact ? 'small' : 'p'"
    :role="retry ? 'alert' : 'status'"
    :class="{ warning: !!retry }"
  >
    {{ message }}
    <button
      v-if="retry"
      class="row"
      @click="$emit('retry')"
    >
      {{ retry }}
    </button>
  </component>
</template>
