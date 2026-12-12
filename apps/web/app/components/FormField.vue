<script setup lang="ts">
defineProps<{ label: string; errors?: string[]; hint?: string }>();
const id = useId();
</script>

<template>
  <div>
    <label :for="id">{{ label }}</label>
    <slot :id="id" />
    <small v-if="hint">{{ hint }}</small>
    <p v-for="e in errors" :key="e" role="alert">{{ e }}</p>
  </div>
</template>
