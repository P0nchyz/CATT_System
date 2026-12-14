<script setup lang="ts">
export type Tone = "neutral" | "info" | "success" | "warning" | "danger";
const props = defineProps<{ tone: Tone; label: string; dot?: boolean }>();
const icons: Record<Tone, string> = {
  neutral: "info",
  info: "info",
  success: "check-circle",
  warning: "warning-circle",
  danger: "x-circle",
};
const icon = computed(() => icons[props.tone]);
</script>

<template>
  <span class="ui-badge" :data-tone="tone" :data-dot="dot ? '' : undefined">
    <span v-if="dot" class="ui-badge-dot" aria-hidden="true" />
    <UiIcon v-else :name="icon" class="ui-badge-icon" />
    {{ label }}
  </span>
</template>
