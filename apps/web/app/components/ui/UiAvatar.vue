<script setup lang="ts">
// Photo when there is one, initials otherwise. The name is shown next to it, so it is decorative.
const props = withDefaults(defineProps<{ name: string; src?: string | null; size?: number }>(), {
  src: null,
  size: 40,
});
const initials = computed(() =>
  props.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join(""),
);
</script>

<template>
  <span class="ui-avatar" :style="{ width: `${size}px`, height: `${size}px` }" aria-hidden="true">
    <img v-if="src" :src="src" alt="" loading="lazy" />
    <span v-else :style="{ fontSize: `${Math.round(size * 0.4)}px` }">{{ initials }}</span>
  </span>
</template>
